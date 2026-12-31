import type { TourDefinition } from "./types";

export const guestTour: TourDefinition = {
  role: "guest",
  version: "1",
  estimatedMinutes: 2,
  welcomeBody:
    "Discover the platform, learn how to navigate its features, and understand how to make the most of your competition experience.",
  helpSummary: [
    "Home is your guest dashboard for event information, standings, announcements and updates.",
    "Challenges shows released challenge metadata only: names, categories and difficulty.",
    "Leaderboard follows public standings, scores and First Blood achievements.",
    "Notifications carries live announcements and update history.",
    "Tickets holds your personal QR ticket; Certificates and Announcements hold official notices and eligible certificates.",
  ],
  steps: [
    {
      id: "guest-hero",
      route: "/",
      target: "guest-dashboard-hero",
      title: "Welcome to the competition",
      body: "This is your guest dashboard. As an attendee, you can follow the public side of KIUT Cyber Competition: event information, released challenge metadata, standings, live updates and announcements. Challenge-solving tools belong to approved competitors.",
    },
    {
      id: "guest-overview",
      route: "/",
      target: "guest-dashboard-overview",
      title: "Your guest dashboard",
      body: "Your dashboard brings event information and competition status together. It shows a public standings snapshot, the released challenge lineup count and the latest available updates and announcements. Organisers control what is public and when.",
    },
    {
      id: "challenge-metadata",
      route: "/challenges",
      title: "Challenge metadata",
      body: "Guests can see released challenge names, categories, difficulty and public solve information. You cannot open protected descriptions, hints, attachments, secret flags or flag submission. Those areas need an approved competitor registration.",
      segments: [
        {
          route: "/challenges",
          target: "guest-sidebar-challenges",
          openMobileNav: true,
          title: "Challenge metadata",
          body: "Open Challenges from the sidebar to explore the released challenge lineup. The guest view stays limited to public metadata.",
        },
        {
          route: "/challenges",
          target: "guest-challenge-metadata",
          title: "Challenge metadata",
          body: "Guests can see released challenge names, categories, difficulty and public solve information. You cannot open protected descriptions, hints, attachments, secret flags or flag submission. Those areas need an approved competitor registration.",
          instruction: "Use the search and filters to explore the released lineup without opening restricted content.",
        },
      ],
    },
    {
      id: "leaderboard",
      route: "/leaderboard",
      title: "Follow the standings",
      body: "Use the leaderboard to follow public competition standings and competitor performance. It shows competition rank, points, challenges solved and First Blood achievements. Standings depend on server-recorded results, and some views may be frozen by the organisers until results are published.",
      segments: [
        {
          route: "/leaderboard",
          target: "guest-sidebar-leaderboard",
          openMobileNav: true,
          title: "Follow the standings",
          body: "Open Leaderboard from the sidebar whenever you want to follow public competition standings.",
        },
        {
          route: "/leaderboard",
          target: "guest-leaderboard",
          title: "Follow the standings",
          body: "Use the leaderboard to follow public competition standings and competitor performance. It shows competition rank, points, challenges solved and First Blood achievements. Standings depend on server-recorded results, and some views may be frozen by the organisers until results are published.",
        },
      ],
    },
    {
      id: "notifications",
      route: "/notifications",
      title: "Live announcements and notifications",
      body: "Competition updates appear through notifications. The bell shows unread updates such as public solve activity, First Blood announcements, milestone news and official notices. The sound control beside it changes live announcement sounds. Open the bell to view the full notification history and filters.",
      segments: [
        {
          route: "/notifications",
          target: "guest-topbar-sound",
          title: "Live announcements and notifications",
          body: "The sound control beside the notification bell turns live announcement sounds on or off for your account.",
          instruction: "Use the sound control to choose whether live announcements play sounds.",
        },
        {
          route: "/notifications",
          target: "guest-topbar-notifications",
          title: "Live announcements and notifications",
          body: "The notification bell shows unread competition updates such as public solve activity, First Blood announcements, milestone news and official notices. Open the bell to view the full notification history.",
          instruction: "Open the notification centre to review updates at any time.",
        },
        {
          route: "/notifications",
          target: "guest-notification-center",
          title: "Live announcements and notifications",
          body: "The notification centre keeps public solve activity, First Blood news, milestones and official announcements in one history. Filter by unread or category to review updates.",
          instruction: "Use the notification filters to review updates.",
        },
      ],
    },
    {
      id: "ticket",
      route: "/tickets",
      title: "Your event ticket",
      body: "Your personal event ticket identifies you for competition attendance. It shows your ticket details and a unique QR code for venue check-in, with PNG and PDF download actions when your ticket is active. If your ticket is not yet available, this page explains the eligibility state.",
      segments: [
        {
          route: "/tickets",
          target: "guest-sidebar-tickets",
          openMobileNav: true,
          title: "Your event ticket",
          body: "Open Tickets from the sidebar whenever you need your personal event pass.",
        },
        {
          route: "/tickets",
          target: "guest-ticket",
          title: "Your event ticket",
          body: "Your personal event ticket identifies you for competition attendance. It shows your ticket details and a unique QR code for venue check-in, with PNG and PDF download actions when your ticket is active. If your ticket is not yet available, this page explains the eligibility state.",
          instruction: "Keep your QR code ready at the venue check-in desk. This tour does not download or scan it.",
        },
      ],
    },
    {
      id: "announcements-certificates",
      title: "Certificates and announcements",
      body: "Official event notices and certificates live on separate pages. Announcements keeps organiser notices you can read again; Certificates shows sample previews and any official certificates issued to eligible attendees.",
      segments: [
        {
          route: "/announcements",
          target: "guest-announcements",
          title: "Certificates and announcements",
          body: "Announcements holds official organiser notices, important information and event updates. Published notices stay available here so you can review them after the notification appears.",
        },
        {
          route: "/certificates",
          target: "guest-certificates",
          title: "Certificates and announcements",
          body: "Certificates holds sample previews and official certificates available to eligible attendees. Issued certificates depend on attendance and event eligibility, so nothing is promised before it is issued.",
        },
      ],
    },
    {
      id: "guest-account",
      route: "/settings",
      title: "Profile, settings and logout",
      body: "Your account menu and Settings let you review account information, change your password, manage notification preferences and sounds, and control your privacy settings. Sign out safely with Log out when you finish.",
      instruction: "Review your account and notification settings here.",
      finish: {
        title: "You're all set! Enjoy KIUT Cyber Competition.",
        body: "Explore the public challenge lineup, follow the standings and keep up with official competition updates.",
      },
      segments: [
        {
          route: "/settings",
          target: "guest-sidebar-settings",
          openMobileNav: true,
          title: "Profile, settings and logout",
          body: "Settings is always available from the bottom of the sidebar. Use it to review your account and preferences.",
        },
        {
          route: "/settings",
          target: "guest-settings",
          title: "Profile, settings and logout",
          body: "Settings shows your account information, appearance preferences, notification preferences and sounds, privacy controls, password and security settings, and session details. You can also use Help to replay this walkthrough.",
        },
        {
          route: "/settings",
          target: "guest-account-menu",
          openAccountMenu: true,
          title: "Profile, settings and logout",
          body: "Your account menu gives quick access to your profile, settings and help. Choose Log out only when you are ready to end your session. This tour never signs you out automatically.",
          instruction: "Choose Log out only when you are ready to leave.",
        },
      ],
    },
  ],
};
