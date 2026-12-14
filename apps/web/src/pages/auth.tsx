import { useMutation } from "@tanstack/react-query";
import { CookingPot } from "lucide-react";
import { ReactNode, useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Session } from "@messmate/api-client";
import { ErrorText } from "../components/ui";
import { api } from "../lib/api";
import { useStore } from "../lib/store";

function Frame({ title, hint, children, foot }: { title: string; hint: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="page w-full max-w-sm">
        <Link to="/" className="mb-6 flex items-center justify-center gap-2 font-semibold">
          <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-ink"><CookingPot size={17} /></span>
          MessMate
        </Link>
        <div className="card p-6">
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mt-1 mb-4 text-sm text-muted">{hint}</p>
          {children}
        </div>
        {foot && <p className="mt-4 text-center text-sm text-muted">{foot}</p>}
      </div>
    </main>
  );
}

type Input = { name: string; label: string; type?: string; autoComplete: string; required?: boolean };

function AuthForm({ inputs, submit, onSubmit }: { inputs: Input[]; submit: string; onSubmit: (v: Record<string, string>) => Promise<unknown> }) {
  const { register, handleSubmit } = useForm<Record<string, string>>();
  const action = useMutation({ mutationFn: onSubmit });
  return (
    <form className="space-y-3" onSubmit={handleSubmit((v) => action.mutate(v))}>
      {inputs.map((i) => (
        <label key={i.name} className="block">
          <span className="label">{i.label}</span>
          <input className="input" type={i.type ?? "text"} autoComplete={i.autoComplete} required={i.required ?? true} {...register(i.name)} />
        </label>
      ))}
      <ErrorText error={action.error} />
      {action.isSuccess && typeof action.data === "string" && <p className="text-sm text-success">{action.data}</p>}
      <button className="btn btn-primary w-full" disabled={action.isPending}>{action.isPending ? "Please wait…" : submit}</button>
    </form>
  );
}

const signIn = (session: Session) => useStore.setState({ token: session.accessToken, user: session.user });
const email = { name: "email", label: "Email", type: "email", autoComplete: "email" };

export function Login() {
  const navigate = useNavigate();
  return (
    <Frame title="Sign in" hint="Your mess accounts, up to date." foot={<>New here? <Link className="text-primary" to="/register">Create an account</Link></>}>
      <AuthForm
        inputs={[email, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }]}
        submit="Sign in"
        onSubmit={async (v) => {
          signIn(await api.post<Session>("/auth/login", v));
          navigate("/app");
        }}
      />
      <Link to="/forgot-password" className="mt-3 block text-center text-sm text-muted hover:text-ink">Forgot password?</Link>
    </Frame>
  );
}

export function Register() {
  const navigate = useNavigate();
  return (
    <Frame title="Create your account" hint="Then create a mess or join one with a code." foot={<>Already registered? <Link className="text-primary" to="/login">Sign in</Link></>}>
      <AuthForm
        inputs={[
          { name: "name", label: "Full name", autoComplete: "name" },
          email,
          { name: "phone", label: "Mobile number (optional)", type: "tel", autoComplete: "tel", required: false },
          { name: "password", label: "Password (8+ characters)", type: "password", autoComplete: "new-password" },
        ]}
        submit="Create account"
        onSubmit={async (v) => {
          signIn(await api.post<Session>("/auth/register", v));
          navigate("/app/start");
        }}
      />
    </Frame>
  );
}

export function Forgot() {
  return (
    <Frame title="Reset your password" hint="We will send a reset link to your email." foot={<Link className="text-primary" to="/login">Back to sign in</Link>}>
      <AuthForm inputs={[email]} submit="Send link" onSubmit={async (v) => (await api.post<{ message: string }>("/auth/forgot-password", v)).message} />
    </Frame>
  );
}

export function Reset() {
  const [params] = useSearchParams();
  return (
    <Frame title="Choose a new password" hint="All other devices will be signed out." foot={<Link className="text-primary" to="/login">Sign in</Link>}>
      <AuthForm
        inputs={[{ name: "password", label: "New password", type: "password", autoComplete: "new-password" }]}
        submit="Set password"
        onSubmit={async (v) => {
          await api.post("/auth/reset-password", { token: params.get("token") ?? "", password: v.password });
          return "Password changed. You can sign in now.";
        }}
      />
    </Frame>
  );
}

export function Verify() {
  const [params] = useSearchParams();
  const action = useMutation({ mutationFn: () => api.post("/auth/verify-email", { token: params.get("token") ?? "" }) });
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current) action.mutate();
    sent.current = true;
  }, [action]);
  return (
    <Frame title="Email verification" hint="Checking your link." foot={<Link className="text-primary" to="/app">Continue</Link>}>
      {action.isSuccess ? <p className="text-sm text-success">Your email is verified.</p> : <ErrorText error={action.error} />}
    </Frame>
  );
}
