import type { TourDefinition } from "./types";

export const guestTour: TourDefinition = {
  role: "guest",
  version: "1",
  estimatedMinutes: 1,
  welcomeBody: "A short tour of the public competition areas available to guests.",
  helpSummary: [
    "Home summarises event information, standings and updates.",
    "Challenges shows public challenge metadata only.",
    "Leaderboard shows public standings and First Blood achievements.",
    "Notifications and Announcements carry official updates.",
    "Tickets holds your QR pass; Settings manages your account.",
  ],
  steps: [
    {
      id: "guest-hero",
      route: "/",
      target: "guest-dashboard-hero",
      title: "Welcome",
      body: "Your guest dashboard for event information, public standings and updates. Challenge solving is for registered competitors.",
    },
    {
      id: "guest-overview",
      route: "/",
      target: "guest-dashboard-overview",
      title: "Event overview",
      body: "Follow released challenge details, public standings and the latest organiser notices here.",
    },
    {
      id: "challenge-metadata",
      route: "/challenges",
      target: "guest-challenge-metadata",
      title: "Challenges",
      body: "Browse released challenge names, categories and difficulty. Descriptions, files, flags and submissions are restricted to competitors.",
    },
    {
      id: "leaderboard",
      route: "/leaderboard",
      target: "guest-leaderboard",
      title: "Leaderboard",
      body: "Follow public standings by competition points, solves and First Bloods. Organisers may freeze standings until results are published.",
    },
    {
      id: "notifications",
      route: "/notifications",
      target: "guest-notification-center",
      title: "Notifications",
      body: "The bell collects public solve activity, First Blood news, milestones and official notices. Filter by unread or category.",
    },
    {
      id: "ticket",
      route: "/tickets",
      target: "guest-ticket",
      title: "Your ticket",
      body: "Your guest QR pass is available after registration. Keep it ready for venue check-in and download a copy if needed.",
    },
    {
      id: "announcements",
      route: "/announcements",
      target: "guest-announcements",
      title: "Announcements",
      body: "Published organiser notices stay here so you can read them again at any time.",
    },
    {
      id: "guest-account",
      route: "/settings",
      target: "guest-settings",
      title: "Settings",
      body: "Review your profile, notification preferences, sound, privacy and security. Log out from the account menu when finished.",
      finish: {
        title: "You're all set! Enjoy KIUT Cyber Competition.",
        body: "Explore the public challenge lineup, follow the standings and keep up with official updates.",
      },
    },
  ],
};
