// Sends a backup (PDF and .tex) to a Discord channel through a webhook. Runs in the browser.
const HOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+\/?(?:\?.*)?$/;
export const isDiscordWebhook = (url: string) => HOOK.test(url.trim());

const MAX_PDF = 9.5 * 1024 * 1024;
const slug = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'document';

type Backup = { project: string; note?: string; pdf?: Blob; tex?: string; texName?: string };

export async function sendToDiscord(url: string, b: Backup): Promise<{ ok: boolean; message: string }> {
  const name = slug(b.project);
  const form = new FormData();
  let content = b.note || `**${b.project}** was built ${new Date().toLocaleString()}`;
  let i = 0;
  if (b.pdf) {
    if (b.pdf.size <= MAX_PDF) form.append(`files[${i++}]`, b.pdf, `${name}.pdf`);
    else content += '\nThe PDF is too large for Discord, so only the .tex file is attached.';
  }
  if (b.tex) form.append(`files[${i++}]`, new Blob([b.tex], { type: 'text/plain' }), b.texName || `${name}.tex`);
  form.append('payload_json', JSON.stringify({ username: 'Scripta', content, allowed_mentions: { parse: [] } }));
  try {
    const res = await fetch(url.trim(), { method: 'POST', body: form });
    if (res.ok) return { ok: true, message: 'Sent to Discord' };
    if (res.status === 404) return { ok: false, message: 'Discord says this webhook does not exist. Check the link.' };
    if (res.status === 429) return { ok: false, message: 'Discord is rate limiting this webhook. Try again in a moment.' };
    return { ok: false, message: `Discord refused the upload (error ${res.status}).` };
  } catch {
    return { ok: false, message: 'Could not reach Discord. Check your connection.' };
  }
}
