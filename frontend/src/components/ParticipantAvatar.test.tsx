import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AvatarVariant } from "../api/types";
import ParticipantAvatar from "./ParticipantAvatar";

const solidVariant: AvatarVariant = {
  id: "solid-highlands-classic-ffffff",
  background_type: "solid",
  background_color: "#12304F",
  gradient_from: null,
  gradient_to: null,
  gradient_direction: null,
  gradient_angle: null,
  silhouette_color: "#FFFFFF",
  silhouette_design: "classic",
};

const gradientVariant: AvatarVariant = {
  id: "gradient-green-blue-to-bottom-right-classic-fff4d6",
  background_type: "gradient",
  background_color: null,
  gradient_from: "#047A4A",
  gradient_to: "#0B5CAD",
  gradient_direction: "to-bottom-right",
  gradient_angle: 135,
  silhouette_color: "#FFF4D6",
  silhouette_design: "classic",
};

afterEach(() => cleanup());

describe("ParticipantAvatar", () => {
  it("renders the assigned human silhouette without initials and applies the saved variant", () => {
    const { container } = render(
      <ParticipantAvatar name="Name User" variant={solidVariant} size="sm" />,
    );
    const avatar = container.querySelector(".ctf-avatar") as HTMLElement;
    expect(avatar).toHaveClass("ctf-avatar-sm");
    expect(avatar).toHaveAttribute("data-avatar-variant", solidVariant.id);
    expect(avatar).toHaveStyle({ background: "rgb(18, 48, 79)" });
    expect(avatar.querySelector("svg.ctf-avatar-silhouette")).not.toBeNull();
    expect(avatar.querySelector("circle")).toHaveAttribute("fill", "#FFFFFF");
    expect(avatar.textContent).not.toContain("NU");
    expect(screen.queryByText("NU")).not.toBeInTheDocument();
  });

  it("renders gradients, different sizes and different variant identities", () => {
    const { container } = render(
      <>
        <ParticipantAvatar name="A" variant={gradientVariant} size="md" />
        <ParticipantAvatar name="B" variant={solidVariant} size="lg" />
      </>,
    );
    const avatars = Array.from(container.querySelectorAll<HTMLElement>(".ctf-avatar"));
    expect(avatars[0]).toHaveClass("ctf-avatar-md");
    expect(avatars[0]).toHaveAttribute("data-avatar-variant", gradientVariant.id);
    expect(avatars[0].style.background).toContain("linear-gradient(135deg");
    expect(avatars[1]).toHaveClass("ctf-avatar-lg");
    expect(avatars[1]).toHaveAttribute("data-avatar-variant", solidVariant.id);
    expect(avatars[0].getAttribute("data-avatar-variant")).not.toBe(
      avatars[1].getAttribute("data-avatar-variant"),
    );
  });

  it("shows an uploaded profile photo first and restores the saved silhouette on image error", () => {
    const { container } = render(
      <ParticipantAvatar
        name="Photo User"
        src="/api/v1/auth/avatar/7/?v=abc"
        variant={gradientVariant}
        alt="Photo User photo"
      />,
    );
    const image = screen.getByRole("img", { name: "Photo User photo" });
    expect(image.tagName).toBe("IMG");
    expect(image).toHaveAttribute("src", "/api/v1/auth/avatar/7/?v=abc");
    expect(container.querySelector("svg.ctf-avatar-silhouette")).toBeNull();

    fireEvent.error(image);
    expect(container.querySelector("img")).toBeNull();
    const avatar = container.querySelector(".ctf-avatar") as HTMLElement;
    expect(avatar).toHaveAttribute("data-avatar-variant", gradientVariant.id);
    expect(avatar.querySelector("svg.ctf-avatar-silhouette")).not.toBeNull();
  });
});
