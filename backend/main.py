import os
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any, Optional

import httpx
import phonenumbers
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator
from supabase import Client, create_client
from twilio.request_validator import RequestValidator
from twilio.rest import Client as TwilioClient
from twilio.twiml.messaging_response import MessagingResponse

load_dotenv()


class SiteCreatePayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    address: Optional[str] = Field(default=None, max_length=255)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Site name is required.")
        return cleaned

    @field_validator("address")
    @classmethod
    def validate_address(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ShiftCreatePayload(BaseModel):
    site_id: str
    start_time: datetime
    end_time: datetime

    @field_validator("end_time")
    @classmethod
    def validate_shift_window(cls, value: datetime, info: Any) -> datetime:
        start_time = info.data.get("start_time")
        if start_time and value <= start_time:
            raise ValueError("Shift end time must be after the start time.")
        return value


class AssignGuardPayload(BaseModel):
    guard_id: Optional[str] = None
    guard_name: Optional[str] = Field(default=None, max_length=120)
    guard_phone_number: Optional[str] = Field(default=None, max_length=32)

    @field_validator("guard_name")
    @classmethod
    def validate_guard_name(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("guard_phone_number")
    @classmethod
    def validate_guard_phone_number(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class Settings(BaseModel):
    supabase_url: str
    supabase_anon_key: str
    supabase_service_role_key: str
    twilio_account_sid: str
    twilio_auth_token: str
    twilio_phone_number: str
    frontend_url: str = "http://localhost:5173"
    shift_confirmation_timeout_minutes: int = 30


@lru_cache
def get_settings() -> Settings:
    missing = [
        name
        for name in (
            "SUPABASE_URL",
            "SUPABASE_ANON_KEY",
            "SUPABASE_SERVICE_ROLE_KEY",
            "TWILIO_ACCOUNT_SID",
            "TWILIO_AUTH_TOKEN",
            "TWILIO_PHONE_NUMBER",
        )
        if not os.getenv(name)
    ]
    if missing:
        raise RuntimeError(
            f"Missing required environment variables: {', '.join(missing)}"
        )
    return Settings(
        supabase_url=os.environ["SUPABASE_URL"].rstrip("/"),
        supabase_anon_key=os.environ["SUPABASE_ANON_KEY"],
        supabase_service_role_key=os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        twilio_account_sid=os.environ["TWILIO_ACCOUNT_SID"],
        twilio_auth_token=os.environ["TWILIO_AUTH_TOKEN"],
        twilio_phone_number=os.environ["TWILIO_PHONE_NUMBER"],
        frontend_url=os.getenv("FRONTEND_URL", "http://localhost:5173"),
        shift_confirmation_timeout_minutes=int(
            os.getenv("SHIFT_CONFIRMATION_TIMEOUT_MINUTES", "30")
        ),
    )


@lru_cache
def get_supabase_admin() -> Client:
    settings = get_settings()
    return create_client(settings.supabase_url, settings.supabase_service_role_key)


@lru_cache
def get_twilio_client() -> TwilioClient:
    settings = get_settings()
    return TwilioClient(settings.twilio_account_sid, settings.twilio_auth_token)


app = FastAPI(title="GuardGrid API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_URL", "http://localhost:5173")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def normalize_phone_number(phone_number: str) -> str:
    try:
        parsed = phonenumbers.parse(phone_number, "US")
    except phonenumbers.NumberParseException as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Phone number is invalid.",
        ) from exc

    if not phonenumbers.is_valid_number(parsed):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Phone number is invalid.",
        )

    return phonenumbers.format_number(
        parsed,
        phonenumbers.PhoneNumberFormat.E164,
    )


def format_shift_window(start_time: str, end_time: str) -> str:
    start_dt = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
    end_dt = datetime.fromisoformat(end_time.replace("Z", "+00:00"))
    return f"{start_dt.strftime('%b %d %I:%M %p')} - {end_dt.strftime('%I:%M %p')} UTC"


async def get_current_operator(
    authorization: Optional[str] = Header(default=None),
) -> dict[str, str]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing bearer token.",
        )

    settings = get_settings()
    token = authorization.replace("Bearer ", "", 1)

    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.supabase_url}/auth/v1/user",
            headers={
                "apikey": settings.supabase_anon_key,
                "Authorization": f"Bearer {token}",
            },
        )

    if response.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Supabase session.",
        )

    payload = response.json()
    return {
        "id": payload["id"],
        "email": payload.get("email", ""),
    }


def refresh_at_risk_shifts(operator_id: str) -> None:
    settings = get_settings()
    supabase = get_supabase_admin()
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=settings.shift_confirmation_timeout_minutes)

    pending_response = (
        supabase.table("shifts")
        .select("id, assignment_sent_at")
        .eq("operator_id", operator_id)
        .eq("status", "pending")
        .execute()
    )

    for shift in pending_response.data or []:
        assignment_sent_at = shift.get("assignment_sent_at")
        if not assignment_sent_at:
            continue
        assigned_at = datetime.fromisoformat(assignment_sent_at.replace("Z", "+00:00"))
        if assigned_at <= cutoff:
            (
                supabase.table("shifts")
                .update({"status": "at_risk"})
                .eq("id", shift["id"])
                .execute()
            )


def send_assignment_sms(guard_phone_number: str, site_name: str, start_time: str, end_time: str) -> None:
    settings = get_settings()
    twilio = get_twilio_client()
    message_body = (
        f"You have a shift at {site_name} from "
        f"{format_shift_window(start_time, end_time)}. Reply YES to confirm."
    )
    twilio.messages.create(
        body=message_body,
        from_=settings.twilio_phone_number,
        to=guard_phone_number,
    )


def ensure_shift(operator_id: str, shift_id: str) -> dict[str, Any]:
    supabase = get_supabase_admin()
    response = (
        supabase.table("shifts")
        .select(
            "id, site_id, start_time, end_time, assigned_guard_id, status, "
            "site:sites!shifts_site_id_fkey(id, name)"
        )
        .eq("operator_id", operator_id)
        .eq("id", shift_id)
        .single()
        .execute()
    )
    if not response.data:
        raise HTTPException(status_code=404, detail="Shift not found.")
    return response.data


@app.get("/api/health")
async def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/sites")
async def create_site(
    payload: SiteCreatePayload,
    operator: dict[str, str] = Depends(get_current_operator),
) -> dict[str, Any]:
    supabase = get_supabase_admin()
    response = (
        supabase.table("sites")
        .insert(
            {
                "operator_id": operator["id"],
                "name": payload.name,
                "address": payload.address,
            }
        )
        .execute()
    )
    return response.data[0]


@app.post("/api/shifts")
async def create_shift(
    payload: ShiftCreatePayload,
    operator: dict[str, str] = Depends(get_current_operator),
) -> dict[str, Any]:
    supabase = get_supabase_admin()

    site = (
        supabase.table("sites")
        .select("id")
        .eq("operator_id", operator["id"])
        .eq("id", payload.site_id)
        .single()
        .execute()
    )
    if not site.data:
        raise HTTPException(status_code=404, detail="Site not found.")

    response = (
        supabase.table("shifts")
        .insert(
            {
                "operator_id": operator["id"],
                "site_id": payload.site_id,
                "start_time": payload.start_time.astimezone(timezone.utc).isoformat(),
                "end_time": payload.end_time.astimezone(timezone.utc).isoformat(),
                "status": "unassigned",
            }
        )
        .execute()
    )
    return response.data[0]


@app.post("/api/shifts/{shift_id}/assign")
async def assign_guard(
    shift_id: str,
    payload: AssignGuardPayload,
    operator: dict[str, str] = Depends(get_current_operator),
) -> dict[str, Any]:
    supabase = get_supabase_admin()
    shift = ensure_shift(operator["id"], shift_id)

    if payload.guard_id:
        guard_response = (
            supabase.table("guards")
            .select("id, name, phone_number")
            .eq("operator_id", operator["id"])
            .eq("id", payload.guard_id)
            .single()
            .execute()
        )
        guard = guard_response.data
    else:
        if not payload.guard_name or not payload.guard_phone_number:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Guard name and phone number are required for a new guard.",
            )
        normalized_phone_number = normalize_phone_number(payload.guard_phone_number)
        existing_guard = (
            supabase.table("guards")
            .select("id, name, phone_number")
            .eq("operator_id", operator["id"])
            .eq("phone_number", normalized_phone_number)
            .limit(1)
            .execute()
        )
        if existing_guard.data:
            guard = existing_guard.data[0]
            (
                supabase.table("guards")
                .update({"name": payload.guard_name})
                .eq("id", guard["id"])
                .execute()
            )
            guard["name"] = payload.guard_name
        else:
            created_guard = (
                supabase.table("guards")
                .insert(
                    {
                        "operator_id": operator["id"],
                        "name": payload.guard_name,
                        "phone_number": normalized_phone_number,
                    }
                )
                .execute()
            )
            guard = created_guard.data[0]

    if not guard:
        raise HTTPException(status_code=404, detail="Guard not found.")

    send_assignment_sms(
        guard["phone_number"],
        shift["site"]["name"],
        shift["start_time"],
        shift["end_time"],
    )

    update_response = (
        supabase.table("shifts")
        .update(
            {
                "assigned_guard_id": guard["id"],
                "status": "pending",
                "assignment_sent_at": datetime.now(timezone.utc).isoformat(),
            }
        )
        .eq("id", shift_id)
        .execute()
    )
    return update_response.data[0]


@app.get("/api/shifts")
async def get_shifts(
    operator: dict[str, str] = Depends(get_current_operator),
) -> list[dict[str, Any]]:
    refresh_at_risk_shifts(operator["id"])
    supabase = get_supabase_admin()
    response = (
        supabase.table("shifts")
        .select(
            "id, site_id, start_time, end_time, assigned_guard_id, status, created_at, "
            "assignment_sent_at, site:sites!shifts_site_id_fkey(name, address), "
            "guard:guards!shifts_assigned_guard_id_fkey(name, phone_number)"
        )
        .eq("operator_id", operator["id"])
        .order("start_time", desc=False)
        .execute()
    )
    return response.data or []


def validate_twilio_signature(request: Request, form_payload: dict[str, str]) -> None:
    settings = get_settings()
    signature = request.headers.get("X-Twilio-Signature")
    if not signature:
        raise HTTPException(status_code=403, detail="Missing Twilio signature.")

    validator = RequestValidator(settings.twilio_auth_token)
    if not validator.validate(str(request.url), form_payload, signature):
        raise HTTPException(status_code=403, detail="Invalid Twilio signature.")


@app.post("/api/webhooks/twilio/replies")
async def twilio_replies(request: Request) -> Response:
    form = await request.form()
    form_payload = {key: value for key, value in form.items()}
    validate_twilio_signature(request, form_payload)

    incoming_body = form_payload.get("Body", "").strip().upper()
    incoming_phone_number = normalize_phone_number(form_payload.get("From", ""))

    response = MessagingResponse()

    if incoming_body != "YES":
        response.message("Reply YES to confirm your shift.")
        return Response(content=str(response), media_type="text/xml")

    supabase = get_supabase_admin()
    guard_response = (
        supabase.table("guards")
        .select("id, operator_id")
        .eq("phone_number", incoming_phone_number)
        .limit(1)
        .execute()
    )
    if not guard_response.data:
        response.message("We could not match your number to a shift.")
        return Response(content=str(response), media_type="text/xml")

    guard = guard_response.data[0]
    refresh_at_risk_shifts(guard["operator_id"])
    pending_shift = (
        supabase.table("shifts")
        .select("id")
        .eq("operator_id", guard["operator_id"])
        .eq("assigned_guard_id", guard["id"])
        .eq("status", "pending")
        .order("assignment_sent_at", desc=True)
        .limit(1)
        .execute()
    )

    if not pending_shift.data:
        response.message("There is no pending shift to confirm.")
        return Response(content=str(response), media_type="text/xml")

    (
        supabase.table("shifts")
        .update({"status": "confirmed"})
        .eq("id", pending_shift.data[0]["id"])
        .execute()
    )
    response.message("Shift confirmed. Thank you.")
    return Response(content=str(response), media_type="text/xml")
