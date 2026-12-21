import { assessPasswordStrength } from "../passwordValidation";

const SEGMENTS = [1, 2, 3, 4, 5];

export default function PasswordStrengthMeter({ password }: { password: string }) {
  const strength = assessPasswordStrength(password);
  if (!strength) return null;

  return (
    <div
      className={`ctf-strength ctf-strength-${strength.level}`}
      data-strength-level={strength.level}
      role="status"
      aria-live="polite"
    >
      <div className="ctf-strength-bars" aria-hidden="true">
        {SEGMENTS.map((segment) => (
          <span
            key={segment}
            className={`ctf-strength-seg${segment <= strength.level ? " filled" : ""}`}
          />
        ))}
      </div>
      <div className="ctf-strength-text">
        <span className="ctf-strength-label">{strength.label}</span>
        <span className="ctf-strength-feedback">{strength.feedback}</span>
      </div>
    </div>
  );
}
