// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN (the workflow passes the built-in one). Without it, the cards keep sample data.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(await fs.readFile(path.join(HERE, 'config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN: nothing fetched, the cards use sample data.');
  process.exit(0);
}

const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes { stargazerCount languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
  body: JSON.stringify({ query, variables: { login: cfg.username } }),
});
const body = await res.json();
if (!res.ok || body.errors || !body.data?.user) {
  console.error('GitHub API error:', JSON.stringify(body.errors ?? body).slice(0, 500));
  process.exit(1);
}

const u = body.data.user;
const cc = u.contributionsCollection;
const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount }));
const langs = new Map();
let stars = 0;
for (const r of u.repositories.nodes) {
  stars += r.stargazerCount;
  for (const e of r.languages.edges) langs.set(e.node.name, (langs.get(e.node.name) ?? 0) + e.size);
}

const data = {
  login: cfg.username,
  fetchedAt: new Date().toISOString(),
  calendar: { total: cc.contributionCalendar.totalContributions, days },
  stats: {
    commits: cc.totalCommitContributions,
    prs: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    stars,
    repos: u.repositories.totalCount,
    followers: u.followers.totalCount,
  },
  languages: [...langs].map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
};

await fs.mkdir(path.join(HERE, 'data'), { recursive: true });
await fs.writeFile(path.join(HERE, 'data', 'github.json'), JSON.stringify(data, null, 2));
console.log(`Saved: ${data.calendar.total} contributions, ${data.stats.repos} public repos, ${data.languages.length} languages.`);
