// Sends email through Resend (https://resend.com/docs/api-reference/emails/send-email).
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const page = (title, body, button, site) => `<!doctype html><html lang="en"><body style="margin:0;background:#eef1ef;padding:28px 14px;font-family:Arial,Helvetica,sans-serif;color:#14181a"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:28px"><tr><td style="background:#ffc91f;border-radius:28px 28px 0 0;padding:22px 28px;font-size:22px;font-weight:bold">${site ? `<img src="${esc(site)}/icon-192.png" width="40" height="40" alt="" style="vertical-align:middle;margin-right:12px;border-radius:10px">` : ''}Paynote</td></tr><tr><td style="padding:28px"><h1 style="margin:0 0 14px;font-size:26px;line-height:1.2">${esc(title)}</h1>${body.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${esc(p)}</p>`).join('')}${button ? `<a href="${esc(button.url)}" style="display:inline-block;background:#14181a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:16px;padding:16px 28px;border-radius:28px">${esc(button.label)}</a><p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#545d59;word-break:break-all">Button not working? Copy this link: ${esc(button.url)}</p>` : ''}</td></tr></table></td></tr></table></body></html>`

export function makeMailer({ key, from, site, api = 'https://api.resend.com/emails' }) {
  if (!key || !from) return null
  return async ({ to, subject, body, button, id }) => {
    const text = [subject, '', ...body, ...(button ? ['', `${button.label}: ${button.url}`] : [])].join('\n')
    const send = () => fetch(api, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
      body: JSON.stringify({ from, to: [to], subject, html: page(subject, body, button, site), text }),
    })
    // One retry for a busy or unreachable service. The idempotency key stops a second copy.
    let r
    for (let i = 0; i < 2; i++) {
      if (i) await new Promise((f) => setTimeout(f, 1500))
      r = await send().catch((e) => ({ ok: false, status: 0, text: async () => e.message }))
      if (r.ok) return
      if (r.status && r.status !== 429 && r.status < 500) break
    }
    throw new Error(`Resend refused the email (${r.status}): ${(await r.text()).slice(0, 300)}`)
  }
}
