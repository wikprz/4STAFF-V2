import { Navigate } from "react-router-dom";
import { Show, SignIn, SignUp } from "@clerk/react";
import { CalendarClock, ClipboardCheck, ShieldCheck } from "lucide-react";

function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#0A0A0C] p-12 text-white lg:flex lg:flex-col lg:justify-between" data-testid="auth-brand-panel">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="" className="size-10 rounded-xl" />
          <span className="font-heading text-2xl font-extrabold tracking-tight">4Staff</span>
        </div>
        <div className="max-w-md space-y-8">
          <h1 className="text-5xl leading-[1.05] font-extrabold tracking-tight">
            Grafik, godziny i wnioski.
            <span className="block text-[#8B2CF5]">Bez rozjazdów.</span>
          </h1>
          <ul className="space-y-4 text-slate-300">
            <li className="flex gap-3"><CalendarClock className="size-5 shrink-0 text-[#8B2CF5]" /> Godziny zapisywane i liczone po stronie serwera.</li>
            <li className="flex gap-3"><ClipboardCheck className="size-5 shrink-0 text-[#8B2CF5]" /> Wnioski wysyłane prosto do GIR Staff.</li>
            <li className="flex gap-3"><ShieldCheck className="size-5 shrink-0 text-[#8B2CF5]" /> Znajomi, wspólny grafik i czat ekipy.</li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">Dane pobierane z GIR Staff</p>
        <div className="pointer-events-none absolute -right-24 -bottom-24 size-96 rounded-full bg-[#8B2CF5]/20 blur-3xl" />
      </aside>
      <main className="flex flex-col items-center justify-center gap-6 bg-background px-4 py-10">
        <div className="flex items-center gap-2.5 lg:hidden">
          <img src="/logo.png" alt="" className="size-9 rounded-xl" />
          <span className="font-heading text-2xl font-extrabold tracking-tight">4Staff</span>
        </div>
        {children}
      </main>
    </div>
  );
}

export function SignInPage() {
  return (
    <AuthLayout>
      <Show when="signed-in">
        <Navigate to="/" replace />
      </Show>
      <div data-testid="sign-in-card">
        <SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp />
      </div>
    </AuthLayout>
  );
}

export function SignUpPage() {
  return (
    <AuthLayout>
      <div data-testid="sign-up-card">
        <SignUp routing="path" path="/sign-up" signInUrl="/sign-in" />
      </div>
    </AuthLayout>
  );
}
