import { useState } from "react";
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertTriangle,
  Rocket,
  Sparkles,
} from "lucide-react";

import "./register.css";

function Register({ onSwitch, onRegistered }) {

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [academicYear, setAcademicYear] = useState("");
  const [semester, setSemester] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [error, setError] = useState("");
  const [popup, setPopup] = useState(false);

  const passwordRules = {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };

  const passwordValid =
    passwordRules.length &&
    passwordRules.uppercase &&
    passwordRules.lowercase &&
    passwordRules.number &&
    passwordRules.special;

  const handleRegister = (e) => {

    e.preventDefault();

    setError("");

    // FULL NAME VALIDATION
    if (!name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    // EMAIL VALIDATION
    if (!email.trim()) {
      setError("Please enter your email.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Please enter a valid email address.");
      return;
    }

    if (!academicYear) {
      setError("Please select your current year.");
      return;
    }
    if (!semester) {
      setError("Please select your current semester.");
      return;
    }

    // PASSWORD VALIDATION
    if (!passwordValid) {
      setError("Password does not meet all the requirements.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    const newUser = { name: name.trim(), email: email.trim(), academicYear, semester, password };
    fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newUser),
    })
      .then(async (response) => {
        const contentType = response.headers.get("content-type") || "";
        const data = contentType.includes("application/json")
          ? await response.json()
          : { message: await response.text() };
        if (!response.ok) throw new Error(data.message || "Registration failed.");
        return data;
      })
      .then(() => {
        setPopup(true);
        setTimeout(() => onRegistered(newUser), 2000);
      })
      .catch((registerError) => setError(registerError.message));
  };

  return (
    <div className="register-page">

      {/* =========================
          LEFT SIDE
      ========================= */}

      <div className="register-visual">

        <div className="register-visual-content">

          {/* ASSIGNTRACK BRANDING */}

          <div className="register-logo-area">

            <img
              src="/assigntrack-logo.png"
              alt="AssignTrack"
              className="register-main-logo"
            />

            <h1>AssignTrack</h1>

            <p>
              Smart Assignment Submission & Tracking
            </p>

          </div>


          {/* STUDENT IMAGE */}

          <div className="register-student-image">

            <img
              src="/student.png"
              alt="Students using AssignTrack"
            />

          </div>


          {/* TAGLINE */}

          <div className="register-tagline">

            <h2>
              Start Your Journey{" "}

              <Rocket
                className="professional-icon"
                size={23}
                strokeWidth={1.8}
              />

            </h2>

            <p>
              Create your account and take control
              of your assignments.
            </p>

          </div>

        </div>

      </div>


      {/* =========================
          RIGHT SIDE FORM
      ========================= */}

      <div className="register-form-section">

        <div className="register-card">

          <div className="form-heading">

            <h2>
              Create Account{" "}

              <Sparkles
                className="professional-icon"
                size={22}
                strokeWidth={1.8}
              />

            </h2>

            <p>
              Activate the login ID your administrator created for
              you (for example 24bit14@aiktc.ac.in).
            </p>

          </div>


          <form onSubmit={handleRegister}>

            {/* FULL NAME */}

            <div className="register-input-group">

              <label>Full Name</label>

              <div className="register-input-wrapper">

                <span className="register-input-icon">

                  <User
                    size={16}
                    strokeWidth={1.8}
                  />

                </span>

                <input
                  type="text"
                  placeholder="Enter your full name"
                  value={name}
                  onChange={(e) =>
                    setName(e.target.value)
                  }
                />

              </div>

            </div>


            {/* EMAIL */}

            <div className="register-input-group">

              <label>College Email</label>

              <div className="register-input-wrapper">

                <span className="register-input-icon">

                  <Mail
                    size={16}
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

            <div className="register-input-group">
              <label>Current Year</label>
              <div className="register-input-wrapper">
                <select
                  value={academicYear}
                  onChange={(e) => { setAcademicYear(e.target.value); setSemester(""); }}
                  required
                >
                  <option value="">Select your year</option>
                  <option value="FY">First Year (FY)</option>
                  <option value="SY">Second Year (SY)</option>
                  <option value="TY">Third Year (TY)</option>
                </select>
              </div>
            </div>

            <div className="register-input-group">
              <label>Current Semester</label>
              <div className="register-input-wrapper">
                <select
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  required
                  disabled={!academicYear}
                >
                  <option value="">Select your semester</option>
                  {(academicYear === "FY" ? ["I", "II"] : academicYear === "SY" ? ["III", "IV"] : academicYear === "TY" ? ["V", "VI"] : []).map((item) => (
                    <option key={item} value={item}>Semester {item}</option>
                  ))}
                </select>
              </div>
            </div>


            {/* PASSWORD */}

            <div className="register-input-group">

              <label>Password</label>

              <div className="register-input-wrapper">

                <span className="register-input-icon">

                  <Lock
                    size={16}
                    strokeWidth={1.8}
                  />

                </span>

                <input
                  type={
                    showPassword
                      ? "text"
                      : "password"
                  }
                  placeholder="Create a strong password"
                  value={password}
                  onChange={(e) =>
                    setPassword(e.target.value)
                  }
                />

                <button
                  type="button"
                  className="register-eye"
                  onClick={() =>
                    setShowPassword(!showPassword)
                  }
                >

                  {showPassword ? (

                    <EyeOff
                      size={17}
                      strokeWidth={1.8}
                    />

                  ) : (

                    <Eye
                      size={17}
                      strokeWidth={1.8}
                    />

                  )}

                </button>

              </div>


              {/* PASSWORD RULES */}

              <div className="password-rules">

                <p
                  className={
                    passwordRules.length
                      ? "valid"
                      : ""
                  }
                >
                  {passwordRules.length
                    ? "✓"
                    : "○"}{" "}
                  At least 8 characters
                </p>

                <p
                  className={
                    passwordRules.uppercase
                      ? "valid"
                      : ""
                  }
                >
                  {passwordRules.uppercase
                    ? "✓"
                    : "○"}{" "}
                  One uppercase letter
                </p>

                <p
                  className={
                    passwordRules.lowercase
                      ? "valid"
                      : ""
                  }
                >
                  {passwordRules.lowercase
                    ? "✓"
                    : "○"}{" "}
                  One lowercase letter
                </p>

                <p
                  className={
                    passwordRules.number
                      ? "valid"
                      : ""
                  }
                >
                  {passwordRules.number
                    ? "✓"
                    : "○"}{" "}
                  One number
                </p>

                <p
                  className={
                    passwordRules.special
                      ? "valid"
                      : ""
                  }
                >
                  {passwordRules.special
                    ? "✓"
                    : "○"}{" "}
                  One special character
                </p>

              </div>

            </div>


            {/* CONFIRM PASSWORD */}

            <div className="register-input-group">

              <label>Confirm Password</label>

              <div className="register-input-wrapper">

                <span className="register-input-icon">

                  <Lock
                    size={16}
                    strokeWidth={1.8}
                  />

                </span>

                <input
                  type={
                    showConfirm
                      ? "text"
                      : "password"
                  }
                  placeholder="Confirm your password"
                  value={confirmPassword}
                  onChange={(e) =>
                    setConfirmPassword(e.target.value)
                  }
                />

                <button
                  type="button"
                  className="register-eye"
                  onClick={() =>
                    setShowConfirm(!showConfirm)
                  }
                >

                  {showConfirm ? (

                    <EyeOff
                      size={17}
                      strokeWidth={1.8}
                    />

                  ) : (

                    <Eye
                      size={17}
                      strokeWidth={1.8}
                    />

                  )}

                </button>

              </div>

            </div>


            {/* ERROR */}

            {error && (

              <div className="register-error">

                <AlertTriangle
                  size={16}
                  strokeWidth={1.8}
                />

                <span>{error}</span>

              </div>

            )}


            {/* BUTTON */}

            <button
              type="submit"
              className="register-button"
            >
              Create Account
            </button>

          </form>


          {/* LOGIN */}

          <p className="already-account">

            Already have an account?

            <button onClick={onSwitch}>
              Login
            </button>

          </p>

        </div>

      </div>


      {/* =========================
          SUCCESS POPUP
      ========================= */}

      {popup && (

        <div className="register-popup-overlay">

          <div className="register-success-popup">

            <div className="register-success-circle">
              ✓
            </div>

            <h2>

              Account Created!{" "}

              <span className="popup-professional-icon">

                <Sparkles
                  size={21}
                  strokeWidth={1.8}
                />

              </span>

            </h2>

            <p>
              Welcome to AssignTrack,{" "}
              <strong>{name}</strong>!
            </p>

            <p>
              Your account has been created successfully.
            </p>

            <div className="register-loading"></div>

          </div>

        </div>

      )}

    </div>
  );
}

export default Register;