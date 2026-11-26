import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import PharmacyDesk from "./PharmacyDesk";
import { supabase, supabaseConfigured } from "../services/supabaseClient";
import type { Role } from "../services/pharmacyService";

type Profile = { role: Role; full_name: string; is_active: boolean };

export default function AuthGate() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(supabaseConfigured));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!alive) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setProfile(null);
      setError("");
    });
    return () => { alive = false; data.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user) { setProfile(null); return; }
    let alive = true;
    setLoading(true);
    supabase.from("profiles").select("role,full_name,is_active").eq("id", session.user.id).single()
      .then(({ data, error: profileError }) => {
        if (!alive) return;
        if (profileError) setError(profileError.message);
        else if (!data.is_active) setError("This account is inactive. Ask an administrator to enable it.");
        else if (!["admin", "pharmacist", "cashier"].includes(data.role)) setError("This account has an unsupported role.");
        else setProfile(data as Profile);
        setLoading(false);
      });
    return () => { alive = false; };
  }, [session]);

  if (!supabaseConfigured || !supabase) return <PharmacyDesk />;
  if (loading) return <main className="auth-screen"><div className="auth-card">Connecting to your pharmacy workspace…</div></main>;

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
    if (signInError) setError(signInError.message);
    setBusy(false);
  }

  async function signOut() { await supabase?.auth.signOut(); }

  if (session && profile) return <PharmacyDesk authenticatedRole={profile.role} authToken={session.access_token} onSignOut={signOut} />;
  if (session && error) return <main className="auth-screen"><section className="auth-card"><b>Supabase account needs setup</b><p>{error}</p><p>If the profiles table is missing, run the project migration in Supabase SQL Editor. New users default to the cashier role.</p><button onClick={signOut}>Sign out</button></section></main>;
  return <main className="auth-screen"><form className="auth-card" onSubmit={signIn}><span className="auth-brand">medstock</span><h1>Sign in</h1><p>Use a pharmacy account created in Supabase Auth.</p>{error&&<div className="auth-error">{error}</div>}<label>Email<input name="email" type="email" autoComplete="username" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" required/></label><button disabled={busy}>{busy?"Signing in…":"Sign in"}</button><small>Account creation is managed from Supabase Auth. Public sign-up is disabled.</small></form></main>;
}
