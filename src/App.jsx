import { useEffect, useState } from "react";

import Login from "./login";
import Register from "./register";

import PortalDashboard from "./PortalDashboard";
import { dashboardPath, getStoredToken, login, logout } from "./api";

function App() {
  const [page, setPage] = useState("login");
  const [currentUser, setCurrentUser] = useState(null);
  const [authError] = useState(() => new URLSearchParams(window.location.search).get("authError") || "");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("authToken");
    if (!token) return;
    localStorage.setItem("assigntrackToken", token);
    fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.json())
      .then((data) => {
        if (data.user) {
          localStorage.setItem("assigntrackUser", JSON.stringify(data.user));
          setCurrentUser(data.user);
        }
      })
      .finally(() => window.history.replaceState({}, document.title, "/"));
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    fetch("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => {
        if (!response.ok) throw new Error("Session expired.");
        return response.json();
      })
      .then(({ user }) => {
        localStorage.setItem("assigntrackUser", JSON.stringify(user));
        const requestedRole = window.location.pathname.split("/")[1];
        if (["student", "faculty", "admin"].includes(requestedRole) && requestedRole !== user.role) {
          window.history.replaceState({}, document.title, dashboardPath(user.role));
        }
      })
      .catch(() => {
        logout();
        setCurrentUser(null);
      });
    }, [currentUser]);

  // ==============================
  // LOGIN
  // ==============================

  const handleLogin = async (credentials) => {
    const user = await login(credentials);
    window.history.replaceState({}, document.title, dashboardPath(user.role));
    setCurrentUser(user);
  };

  // ==============================
  // LOGOUT
  // ==============================

  const handleLogout = () => {
    logout();
    setCurrentUser(null);
    setPage("login");
    window.history.replaceState({}, document.title, "/");
  };

  // ==============================
  // ROLE BASED DASHBOARD
  // ==============================

  if (currentUser) {

    if (["student", "faculty", "admin"].includes(currentUser.role)) {
      return <PortalDashboard user={currentUser} onLogout={handleLogout} />;
    }

    // UNKNOWN ROLE
    return (
      <div style={{ padding: "40px" }}>
        <h2>Invalid user role</h2>

        <button onClick={handleLogout}>
          Back to Login
        </button>
      </div>
    );
  }

  // ==============================
  // LOGIN / REGISTER
  // ==============================

  return (
    <>
      {page === "login" ? (
        <Login
          onSwitch={() => setPage("register")}
          onLogin={handleLogin}
          initialError={authError}
        />
      ) : (
        <Register
          onSwitch={() => setPage("login")}
          onRegistered={() => setPage("login")}
        />
      )}
    </>
  );
}

export default App;