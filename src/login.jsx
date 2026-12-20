import { useEffect, useState } from "react";
import {
  User,
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
  PartyPopper,
} from "lucide-react";

import ForgotPassword from "./ForgotPassword";
import "./login.css";

const DEMO_ACCOUNTS = [
  { role: "Student", email: "24bit14@aiktc.ac.in", password: "Student@123" },
  { role: "Faculty", email: "rahul.sharma@aiktc.ac.in", password: "Faculty@123" },
  { role: "Admin", email: "admin@aiktc.ac.in", password: "Admin@123" },
];

function Login({ onSwitch, onLogin, initialError = "" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);

  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState(initialError);
  const [showForgot, setShowForgot] = useState(false);
  const [showDemo, setShowDemo] = useState(false);
  useEffect(() => {
    fetch("/api/auth/providers").then((response) => response.json()).then((data) => setShowDemo(Boolean(data.demo))).catch(() => {});
  }, []);
  const [popup, setPopup] = useState(false);
  const [popupName, setPopupName] = useState("");

  const handleLogin = (e) => {
    e.preventDefault();

    setError("");

    if (!email.trim() || !password.trim()) {
      setError("Please enter college email and password.");
      return;
    }

    onLogin({ email: email.trim(), password, remember })
      .then((user) => {
        setPopupName(user.name);
        setPopup(true);
      })
      .catch((loginError) => setError(loginError.message));
  };

  return (
    <div className="auth-page">

      {/* =================================================
          LEFT SIDE
      ================================================= */}

      <div className="auth-visual">

        <div className="visual-content">

          

    
        


          {/* ASSIGNTRACK BRANDING */}

          <div className="logo-area">

            <img
              src="/assigntrack-logo.png"
              alt="AssignTrack Logo"
              className="main-logo"
            />

            <h1>AssignTrack</h1>

            <p>
              Smart Assignment Submission & Tracking
            </p>

          </div>


          {/* STUDENT IMAGE */}

          <div className="student-image-container">

            <img
              src="/student.png"
              alt="Students using AssignTrack"
              className="student-image"
            />

          </div>


          {/* TAGLINE */}

          <div className="visual-text">

            <h2>Stay Organized.</h2>

            <h2>Submit On Time.</h2>

            <p>
              Manage your assignments easily and never
              miss a deadline.
            </p>

          </div>

        </div>

      </div>


      {/* =================================================
          RIGHT SIDE
      ================================================= */}

      <div className="auth-form-section">

        <div className="auth-card">

          {/* MOBILE ASSIGNTRACK BRANDING */}

          <div className="mobile-branding">

            <img
              src="/assigntrack-logo.png"
              alt="AssignTrack"
            />

            <strong>AssignTrack</strong>

          </div>


          {/* FORM HEADING */}

          <div className="form-heading">

            <h2>
              Welcome Back!{" "}
              <span className="heading-icon">
                <PartyPopper
                  size={24}
                  strokeWidth={1.8}
                />
              </span>
            </h2>

            <p>
              Login to continue to your AssignTrack account
            </p>

          </div>


          <form onSubmit={handleLogin}>

            {/* COLLEGE EMAIL */}

            <div className="input-group">

              <label>College Email</label>

              <div className="input-wrapper">

                <span className="input-icon">
                  <User
                    size={18}
                    strokeWidth={1.8}
                  />
                </span>

                <input
                  type="email"
                  placeholder="Enter your college email"
                  value={email}
                  onChange={(e) =>
                    setEmail(e.target.value)
                  }
                />

              </div>

            </div>


            {/* PASSWORD */}

            <div className="input-group">

              <label>Password</label>

              <div className="input-wrapper">

                <span className="input-icon">
                  <Lock
                    size={18}
                    strokeWidth={1.8}
                  />
                </span>

                <input
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) =>
                    setPassword(e.target.value)
                  }
                />

                <button
                  type="button"
                  className="eye-button"
                  onClick={() =>
                    setShowPassword(!showPassword)
                  }
                >
                  {showPassword ? (
                    <EyeOff
                      size={18}
                      strokeWidth={1.8}
                    />
                  ) : (
                    <Eye
                      size={18}
                      strokeWidth={1.8}
                    />
                  )}
                </button>

              </div>

            </div>


            {/* ERROR */}

            {error && (
              <div className="error-message">

                <AlertTriangle
                  size={17}
                  strokeWidth={1.8}
                />

                <span>{error}</span>

              </div>
            )}


            {/* REMEMBER / FORGOT */}

            <div className="forgot-row">

              <label className="remember">

                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />

                <span>Remember me</span>

              </label>

              <button
                type="button"
                className="forgot-button"
                onClick={() => setShowForgot(true)}
              >
                Forgot Password?
              </button>

            </div>


            {/* LOGIN BUTTON */}

            <button
              type="submit"
              className="login-button"
            >
              Login
            </button>

          </form>

          {showDemo && <div className="demo-accounts">
            <span className="demo-title">Demo accounts (click to fill)</span>
            <div className="demo-list">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  type="button"
                  key={a.role}
                  className="demo-chip"
                  onClick={() => { setEmail(a.email); setPassword(a.password); setError(""); }}
                >
                  {a.role}
                </button>
              ))}
            </div>
          </div>}

          {/* OR */}

          <div className="divider">
            <span>OR</span>
          </div>


          {/* SOCIAL LOGIN */}

          <div className="social-buttons">

            <button
              type="button"
              onClick={() => { window.location.href = "/api/auth/google"; }}
            >
              <span>G</span>
              Continue with Google
            </button>

            <button
              type="button"
              onClick={() =>
                alert(
                  "Microsoft login will be connected when authentication is added."
                )
              }
            >
              <span>M</span>
              Continue with Microsoft
            </button>

          </div>


          {/* REGISTER */}

          <p className="switch-text">

            Don't have an account?

            <button onClick={onSwitch}>
              Create Account
            </button>

          </p>

        </div>

      </div>


      {/* =================================================
          SUCCESS POPUP
      ================================================= */}

      {showForgot && (
        <ForgotPassword
          initialEmail={email}
          onClose={() => setShowForgot(false)}
        />
      )}

      {popup && (

        <div className="popup-overlay">

          <div className="success-popup">

            <div className="success-circle">
              ✓
            </div>

            <h2>

              Welcome, {popupName}!{" "}

              <PartyPopper
                className="popup-icon"
                size={23}
                strokeWidth={1.8}
              />

            </h2>

            <p>
              Login successful!
              <br />
              Redirecting you to AssignTrack...
            </p>

            <div className="loading-line"></div>

          </div>

        </div>

      )}

    </div>
  );
}

export default Login;