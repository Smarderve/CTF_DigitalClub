import { useEffect, useState } from "react";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function ParticipantAvatar({
  name,
  src,
  size = "md",
  className = "",
  alt,
}: {
  name: string;
  src?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const classes = `ctf-avatar ctf-avatar-${size}${className ? ` ${className}` : ""}`;
  if (src && !failed) {
    return (
      <span className={classes}>
        <img src={src} alt={alt ?? ""} decoding="async" onError={() => setFailed(true)} />
      </span>
    );
  }
  return (
    <span
      className={classes}
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      {initials(name || "Account")}
    </span>
  );
}
