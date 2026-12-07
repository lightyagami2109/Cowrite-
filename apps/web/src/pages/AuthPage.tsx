import { useEffect, useState, type FormEvent } from "react";
import { loginSchema, registerSchema } from "@cowrite/shared";
import { AuthError, login, register } from "../lib/auth";
import { linkHandler, navigate, safeNext } from "../lib/router";
import { Button, ErrorText, TextInput } from "../components/ui";
import { Logo } from "../components/Logo";

type Mode = "login" | "register";
type Fields = Partial<Record<"email" | "name" | "password", string>>;

type Props = {
  mode: Mode;
  next: string | null;
  /** Prefilled email, e.g. after "no account with this email" on sign in. */
  email?: string | null;
  /** Set when sign in sent the user here because the email has no account. */
  fromLogin?: boolean;
};

export function AuthPage({ mode, next, email, fromLogin }: Props) {
  const [form, setForm] = useState({ email: email ?? "", name: "", password: "" });
  const [fieldErrors, setFieldErrors] = useState<Fields>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : "";
  const showNoAccountNotice = isRegister && fromLogin && Boolean(email);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    // Same Zod schema as the server: instant feedback, no round trip.
    const parsed = (isRegister ? registerSchema : loginSchema).safeParse(form);
    if (!parsed.success) {
      const errs: Fields = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Fields;
        errs[key] ??= issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      if (isRegister) await register(registerSchema.parse(form));
      else await login(loginSchema.parse(form));
      navigate(safeNext(next), { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof AuthError && err.code === "no_account") {
        // New here: go to sign-up with the email already filled in.
        const params = new URLSearchParams({ email: form.email.trim(), from: "login" });
        if (next) params.set("next", next);
        navigate(`/register?${params}`);
        return;
      }
      if (err instanceof AuthError && err.code === "wrong_password") {
        setFieldErrors({ password: "Wrong password. Try again." });
        return;
      }
      setError(err instanceof AuthError ? err.message : "Cannot reach the server. Is it running?");
    }
  };

  const field = (name: keyof Fields, label: string, type: string, autoComplete: string, autoFocus = false) => (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-[13px] font-medium text-ink">
        {label}
      </label>
      <TextInput
        id={name}
        type={type}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        value={form[name]}
        onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        aria-invalid={Boolean(fieldErrors[name])}
        aria-describedby={fieldErrors[name] ? `${name}-error` : undefined}
      />
      {fieldErrors[name] && (
        <p id={`${name}-error`} className="mt-1.5 text-[13px] text-danger">
          {fieldErrors[name]}
        </p>
      )}
    </div>
  );

  const switchHref = `/${isRegister ? "login" : "register"}${nextQuery}`;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <ProductPreview />

      <main className="flex flex-col bg-surface px-6 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto flex w-full max-w-[22rem] flex-1 flex-col pt-14 pb-10 sm:justify-center sm:pt-10">
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-ink">
            {isRegister ? "Create your account" : "Sign in"}
          </h1>
          <p className="mt-1.5 text-ink-2">
            {isRegister ? "Start a document and invite your team." : "Welcome back. Your documents are waiting."}
          </p>

          {showNoAccountNotice && (
            <div role="status" className="mt-6 rounded-lg border border-warn/30 bg-warn-soft px-3.5 py-3 text-[13px] text-warn">
              There is no account for <span className="font-semibold">{email}</span> yet. Create one below, or{" "}
              <a href={`/login${nextQuery}`} onClick={linkHandler(`/login${nextQuery}`)} className="font-semibold underline">
                go back
              </a>{" "}
              if you mistyped the email.
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
            {isRegister && field("name", "Name", "text", "name", true)}
            {field("email", "Email", "email", "email", !isRegister && !email)}
            {field("password", "Password", "password", isRegister ? "new-password" : "current-password", Boolean(email))}
            {isRegister && <p className="-mt-2 text-xs text-ink-3">At least 8 characters.</p>}
            <ErrorText>{error}</ErrorText>
            <Button type="submit" variant="primary" size="lg" disabled={busy} className="w-full">
              {busy ? "Please wait…" : isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>

          <p className="mt-6 text-center text-[13px] text-ink-2">
            {isRegister ? "Already have an account? " : "New to CoWrite? "}
            <a href={switchHref} onClick={linkHandler(switchHref)} className="font-semibold text-accent hover:underline">
              {isRegister ? "Sign in" : "Create an account"}
            </a>
          </p>
        </div>
      </main>
    </div>
  );
}

/** Types its text once, letter by letter (instantly if the user prefers less motion). */
function TypingText({ text }: { text: string }) {
  const [count, setCount] = useState(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? text.length : 0,
  );
  useEffect(() => {
    if (count >= text.length) return;
    const t = setTimeout(() => setCount((c) => c + 1), count === 0 ? 700 : 70 + Math.random() * 60);
    return () => clearTimeout(t);
  }, [count, text.length]);
  return <span className="text-ink">{text.slice(0, count)}</span>;
}

/** Left half: a sheet of paper with two people writing on it. */
function ProductPreview() {
  return (
    <aside className="relative hidden flex-col justify-between overflow-hidden bg-desk px-12 py-10 lg:flex" aria-hidden>
      <Logo />
      <div className="mx-auto w-full max-w-[30rem]">
        <div className="rounded-xl bg-paper px-9 py-8 shadow-paper">
          <p className="font-serif text-[26px] font-semibold leading-tight tracking-tight text-ink">Launch checklist</p>
          <div className="mt-5 space-y-3 font-serif text-[15px] leading-relaxed text-ink-2">
            <p>
              Final copy is due Friday. Meera owns the{" "}
              <span className="border-b-2 border-highlight-strong bg-highlight">pricing page</span>, and Arjun is
              checking every link.
            </p>
            <p className="relative">
              <TypingText text="Ship it on Monday morning" />
              <span className="demo-caret relative ml-px inline-block h-[1.15em] w-[2px] translate-y-[3px] bg-[#0b6b69]">
                <span className="absolute -top-[1.35em] left-0 rounded-[4px] rounded-bl-none bg-[#0b6b69] px-1.5 py-px font-sans text-[10px] font-semibold text-white">
                  Meera
                </span>
              </span>
            </p>
            <p className="relative">
              Press kit goes out the same day
              <span className="relative ml-px inline-block h-[1.15em] w-[2px] translate-y-[3px] bg-[#c2410c]">
                <span className="absolute -top-[1.35em] left-0 rounded-[4px] rounded-bl-none bg-[#c2410c] px-1.5 py-px font-sans text-[10px] font-semibold text-white">
                  Arjun
                </span>
              </span>
            </p>
          </div>
        </div>
        <div className="ml-auto mt-3 w-60 rounded-xl border border-line bg-surface p-3 shadow-paper">
          <p className="text-xs font-semibold text-ink">Arjun</p>
          <p className="mt-0.5 text-[13px] text-ink-2">Should pricing show yearly plans too?</p>
        </div>
      </div>
      <div>
        <p className="max-w-[26rem] font-serif text-[22px] leading-snug text-ink">
          One document, the whole team writing in it at once.
        </p>
        <p className="mt-2 max-w-[26rem] text-ink-2">
          See every cursor live, comment on any sentence, and keep working when the Wi-Fi drops.
        </p>
      </div>
    </aside>
  );
}
