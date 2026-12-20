// Display examples only. Wire types and transport belong to the TARS client in M2.
export type Message = {
  role: "user" | "assistant";
  content: string;
  checks?: string[];
};

export type Conversation = {
  id: string;
  title: string;
  profile: string;
  status: "running" | "idle" | "hibernated";
  messages: Message[];
};

export const samples: Conversation[] = [
  {
    id: "retry",
    title: "Retry interrupted uploads",
    profile: "Engineering",
    status: "idle",
    messages: [
      { role: "user", content: "When a connection drops, uploads start from scratch. Can you fix that and check what happens if the final response gets lost?" },
      { role: "assistant", content: "I found the problem in the retry handler. It was creating a new upload on every attempt, even when the server had already saved part of the file." },
      {
        role: "assistant",
        checks: ["Resumed at the last confirmed byte after a disconnect", "Recovered a completed upload after a lost response"],
        content: "Retries now check the server’s offset and send only the missing bytes. If the file already arrived, the client shows the existing receipt. Both tests passed.",
      },
    ],
  },
  {
    id: "build",
    title: "Check the desktop build",
    profile: "Platform testing",
    status: "running",
    messages: [
      { role: "user", content: "Check the new installer on a clean machine." },
      { role: "assistant", content: "The build finished. I’m checking that the app can start with an empty settings directory." },
    ],
  },
  {
    id: "history",
    title: "Review session history",
    profile: "Engineering",
    status: "hibernated",
    messages: [
      { role: "user", content: "Why are the most recent sessions missing after a reconnect?" },
      { role: "assistant", content: "The sidebar restored an old cursor without its matching session list. Fetching a new snapshot on launch fixed the gap." },
    ],
  },
];
