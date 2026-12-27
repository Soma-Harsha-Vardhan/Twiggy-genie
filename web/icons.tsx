const icons = {
  Genie: "M12 2C13.5 9 15 10.5 22 12Q14 13 12 22Q10 13 2 12Q10 10 12 2ZM20 2v4m-2-2h4",
  "Pick for me": "M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 8h.2M12 12h.2M17 16h.2",
  Browse: "M3 21h18M5 21V11m14 0v10M3 8l2-5h14l2 5a3 3 0 0 1-6 0a3 3 0 0 1-6 0a3 3 0 0 1-6 0ZM9 21v-6h6v6",
  Groups: "M2 20v-2q0-5 7-5t7 5v2M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M16 4q5 3 0 6m2 4q4 1 4 6",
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
export const pages = ["Genie", "Pick for me", "Browse", "Groups", "Orders", "AI Safety Lab", "Evals"] as const;
export type Page = (typeof pages)[number];
