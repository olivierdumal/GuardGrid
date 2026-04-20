import { useState } from "react";
import { supabase } from "../lib/supabase";

export function AuthPanel({ setError, setMessage }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState("signup");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setMessage("");

    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
        });
        if (error) throw error;
        if (!data.session) {
          setMessage("Check your inbox to finish sign up.");
        } else {
          setMessage("Account created.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        setMessage("Welcome back.");
      }
    } catch (authError) {
      setError(authError.message || "Could not authenticate.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          autoComplete="email"
          id="email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="ops@guardgrid.com"
          required
          type="email"
          value={email}
        />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          id="password"
          minLength={8}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Minimum 8 characters"
          required
          type="password"
          value={password}
        />
      </div>
      <div className="two-up">
        <button className="primary-button" disabled={submitting} type="submit">
          {submitting ? "Working..." : mode === "signup" ? "Create account" : "Sign in"}
        </button>
        <button
          className="secondary-button"
          onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
          type="button"
        >
          {mode === "signup" ? "I already have an account" : "Create a new account"}
        </button>
      </div>
    </form>
  );
}
