const icons = {
  Mic: "M9 5a3 3 0 1 1 6 0v7a3 3 0 0 1-6 0ZM5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-3 0h6",
  Speaker: "M3 9v6h4l5 4V5L7 9ZM16 8q4 4 0 8M19 5q7 7 0 14",
  History: "M3 10a9 9 0 1 1 1 7M3 4v6h6M12 7v5l3 2",
  Shuffle: "M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m6-7q1-2 3-2h3m-3-3 3 3-3 3",
  Sunrise: "M2 18h20M5 21h14M6 18a6 6 0 0 1 12 0M12 3v5M3 9l2 2m16-2-2 2M9 6l3-3 3 3",
  Moon: "M20 15a9 9 0 0 1-11-12 9.5 9.5 0 1 0 11 12ZM17 2v7m-3.5-3.5h7",
  Sun: "M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  Chevron: "M6 9l6 6 6-6",
  Sound: "M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4",
  Stop: "M5 5h14v14H5Z",
  Genie: "M12 2C13.5 9 15 10.5 22 12Q14 13 12 22Q10 13 2 12Q10 10 12 2ZM20 2v4m-2-2h4",
  "Pick for me": "M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 8h.2M12 12h.2M17 16h.2",
  Browse: "M3 21h18M5 21V11m14 0v10M3 8l2-5h14l2 5a3 3 0 0 1-6 0a3 3 0 0 1-6 0a3 3 0 0 1-6 0ZM9 21v-6h6v6",
  Groups: "M2 20v-2q0-5 7-5t7 5v2M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 4q5 3 0 6m2 4q4 1 4 6",
  "Rescue Simulator": "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM5 5l4 4m6 6 4 4M5 19l4-4m6-6 4-4",
  Orders: "M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2ZM9 9h6m-6 4h4",
  Evals: "M3 3v18h18M8 16v-4m5 4V5m5 11V9",
  "AI Safety Lab": "M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM8 11l3 3 5-5",
  Lab: "M9 2h6m-5 0v8l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V2M8 14h8",
  Clock: "M12 3a9 9 0 1 0 .01 0M12 7v5l3 2",
  Shield: "M12 2l8 3v6q0 7-8 11-8-4-8-11V5ZM8 11l3 3 5-5",
  Pin: "M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13ZM12 6a3 3 0 1 0 .01 0",
  Search: "M10 3a7 7 0 1 0 .01 0M15 15l6 6",
  Bag: "M5 7h14l2 14H3ZM9 10V6a3 3 0 0 1 6 0v4",
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export const pages = ["Genie", "Pick for me", "Browse", "Groups", "Orders", "Rescue Simulator", "AI Safety Lab", "Evals"] as const;
export type Page = (typeof pages)[number];
