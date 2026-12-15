// apps/web/lib/server-agent/install-note.ts
// The line shown under the install command: what the script does as root, and what runs afterwards
// (docs/server-agent.md, "Running without root").
export const AGENT_ROOT_NOTE =
  'The script needs root once to install Docker if it is missing and to set up the agent as a service. ' +
  'After that the agent runs as its own user, mcloud-agent, not root, and reaches Docker through a filter ' +
  'that refuses privileged containers and access to the server’s files.'
