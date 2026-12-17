export const agents = [
  {
    name: 'TITAN',
    credits: 5,
    role: 'Rapid Triage · 5 Credits',
    scope: 'Text · Image · Video · Audio',
    description: 'Fast, lightweight multi-modal verification across Text, Image, Video, and Audio.',
    portrait: '/agents/titan.jpg',
  },
  {
    name: 'MARS',
    credits: 10,
    role: 'Signal Analyst · 10 Credits',
    scope: 'Text · Image · Video · Audio',
    description: 'Balanced multi-modal forensic analysis calibrating for media compression and signal quality.',
    portrait: '/agents/mars.jpg',
  },
  {
    name: 'JUPITER',
    credits: 15,
    role: 'Red-Team Skeptic · 15 Credits',
    scope: 'Text · Image · Video · Audio',
    description: 'Deep adversarial and OSINT multi-modal analysis testing false positives and provenance.',
    portrait: '/agents/jupiter.jpg',
  },
  {
    name: 'ORION',
    credits: 20,
    role: 'Flagship Analyst · 20 Credits',
    scope: 'Text · Image · Video · Audio',
    description: 'Heavyweight flagship multi-modal analysis unlocking deep physics and semantic inspection.',
    portrait: '/agents/orion.jpg',
  },
  {
    name: 'ALEXANDER',
    credits: 30,
    role: 'Supreme Judge · Swarm Mode (30 Credits)',
    scope: 'Swarm Arbiter · All Modalities',
    description: 'Exclusive Swarm arbiter who reads the full 4-agent debate transcript and issues the final Iron-Clad Ruling.',
    portrait: '/agents/alexander.jpg',
  },
];

export const agentsByName = Object.fromEntries(agents.map(agent => [agent.name, agent]));
