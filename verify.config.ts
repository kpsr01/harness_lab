export interface RevylCheckSpec {
  id: string;
  name: string;
  path: string;
  assertions: string[];
}

export interface RevylVerifyConfig {
  project: string;
  baseUrlEnv: string;
  checks: RevylCheckSpec[];
}

const verifyConfig: RevylVerifyConfig = {
  project: "harness-lab",
  baseUrlEnv: "NEXT_PUBLIC_APP_URL",
  checks: [
    {
      id: "arena-side-by-side",
      name: "Side-by-side race arena renders both baseline and challenger panes",
      path: "/",
      assertions: [
        "Baseline and Challenger status headers are both visible without horizontal overflow",
        "Configuration diff bar displays exact delta between harnesses",
        "Independent verification check breakdown is readable",
      ],
    },
    {
      id: "kanban-challenge-preview",
      name: "React Kanban challenge filter and column layout integrity",
      path: "/preview/react-kanban-bugfix",
      assertions: [
        "Priority filter badges render cleanly without clipping",
        "Active filter state updates card list and column counts accurately",
      ],
    },
  ],
};

export default verifyConfig;
