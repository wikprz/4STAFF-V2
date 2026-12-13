import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import { AuthBridge, RequireAuth } from "@/components/auth/RequireAuth";
import { SignInPage, SignUpPage } from "@/pages/Auth";
import Hours from "@/pages/Hours";
import Requests from "@/pages/Requests";
import Friends, { FriendSchedule } from "@/pages/Friends";
import SettingsPage from "@/pages/Settings";
import AdminPage from "@/pages/Admin";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ClerkAuthProvider>
      <AuthBridge>
        <Routes>
          <Route path="/sign-in/*" element={<SignInPage />} />
          <Route path="/sign-up/*" element={<SignUpPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/" element={<Hours />} />
            <Route path="/requesty" element={<Requests />} />
            <Route path="/ekipa" element={<Friends />} />
            <Route path="/ekipa/:code" element={<FriendSchedule />} />
            <Route path="/ustawienia" element={<SettingsPage />} />
            <Route path="/admin" element={<AdminPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthBridge>
      <Toaster richColors closeButton theme="dark" mobileOffset={{ bottom: 76 }} />
    </ClerkAuthProvider>
  );
}
