import { useEffect, useState } from "react";
import type { AvatarVariant } from "../api/types";
import { avatarBackground, resolveAvatarVariant } from "../avatar";

export default function ParticipantAvatar({
  name,
  src,
  variant,
  size = "md",
  className = "",
  alt,
}: {
  name?: string;
  src?: string | null;
  variant?: AvatarVariant | null;
  size?: "sm" | "md" | "lg";
  className?: string;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const resolved = resolveAvatarVariant(variant);
  const classes = `ctf-avatar ctf-avatar-${size}${className ? ` ${className}` : ""}`;
  if (src && !failed) {
    return (
      <span className={classes} data-avatar-variant={resolved.id}>
        <img src={src} alt={alt ?? ""} decoding="async" onError={() => setFailed(true)} />
      </span>
    );
  }
  return (
    <span
      className={classes}
      style={{ background: avatarBackground(resolved) }}
      data-avatar-variant={resolved.id}
      role={alt || name ? "img" : undefined}
      aria-label={alt || name || "Profile avatar"}
      aria-hidden={alt || name ? undefined : true}
    >
      <svg className="ctf-avatar-silhouette" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <circle cx="32" cy="21" r="11.2" fill={resolved.silhouette_color} />
        <path
          d="M11 58c0-12 9.4-23 21-23s21 11 21 23H11z"
          fill={resolved.silhouette_color}
        />
      </svg>
    </span>
  );
}
