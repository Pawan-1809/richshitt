# richShitt

A board for bills. Someone posts what they owe and how to pay them. Someone else pays it, in full or in part, and attaches the screenshot. Nobody here holds the money.

**Live:** https://richshitt.vercel.app

## The flow

1. **Post.** Name or nickname, city (optional), amount, what it is for, why (optional), and a way to be paid: a UPI ID or an uploaded payment QR. Amount and payee are required, because a bill without them cannot be paid.
2. **Pay.** A payer opens the card and pays on UPI, any amount from ₹1 up to what is left. The card shows a UPI deep link, a copyable ID, or the poster's QR.
3. **Prove it.** The payer attaches a screenshot and chooses how to be credited: a name, a name and photo, or anonymous.
4. **Confirm.** The contribution sits as *pending* and the progress bar does not move. Only the person who posted the card can confirm the money arrived. Then it counts.
5. **Close.** When confirmed contributions reach the total, the card closes itself: grey, inactive, no more paying, no more dares, and it moves to *Satisfied gareebs* as proof. One payer or ten, the rule is the same.

**Dares.** A payer can attach a dare to a card instead of paying straight away. It is public on the card. The poster accepts or declines; only then does the payer pay. Declined dares stay on the card, marked declined.

### Who approves a screenshot, and why

The poster does. There is no bank feed here, so a screenshot on its own proves nothing: anyone can upload a picture of a payment they never made. Accepting screenshots on trust would let any visitor close any card and post a fake "satisfied" trophy. So a contribution is created `pending`, and only the poster's browser (which holds that card's key) can turn it into `confirmed`.

The poster has no incentive to fake it either: confirming money that never arrived only closes their own bill.

## Data model

One JSON record per card, stored as a blob:

```
demands/<id>.json
{
  id, createdAt, updatedAt,
  name, city, amount, purpose, reason,
  payee: { type: "upi", upiId } | { type: "qr", qrUrl },
  status: "open" | "satisfied" | "deleted",
  dares: [{ id, text, createdAt, status: "pending"|"accepted"|"declined"|"closed" }],
  contributions: [{
    id, createdAt, amount,
    credit: { mode: "name"|"photo"|"anon", name?, photoUrl? },
    proofUrl, status: "pending"|"confirmed"|"rejected", confirmedAt
  }],
  raised,            // derived: sum of confirmed contributions
  closedAt,
  ownerTokenHash,    // sha256 of the poster's key, the only write authority
  ipHash             // rate limiting only
}
```

Images live next to it: `qr/<id>.<ext>`, `proof/<id>-<cid>.<ext>`, `credit/<id>-<cid>.<ext>`.

## Store

**Vercel Blob**, on the project's own store (`richshitt-store`, public access, iad1). No extra account, no marketplace database, no paid tier. Blob reads are cache-busted per request and API responses are sent `no-store` at every cache layer, so a confirmed contribution shows up immediately.

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/demands?status=open\|satisfied` | List cards |
| POST | `/api/demands` | Create a card, returns the poster key once |
| GET | `/api/demands/:id` | One card |
| POST | `/api/demands/:id/dare` | Add a dare |
| POST | `/api/demands/:id/dare/:dareId/respond` | Accept or decline (poster key) |
| POST | `/api/demands/:id/contribute` | Add a contribution with a screenshot |
| POST | `/api/demands/:id/contrib/:cid/respond` | Confirm or reject (poster key) |
| DELETE | `/api/demands/:id` | Take a card down (poster key) |

All of it is one function, `api/app.js`, routed by `vercel.json`.

## Abuse protection

- 8 posts or dares per hour per IP, 400 per hour across the site, counted in the same store.
- Uploads: PNG/JPG/WebP only, 2 MB cap on screenshots and QR images, 1.5 MB on credit photos.
- Field lengths capped; the poster's key is the only way to confirm, respond or delete.
- No account, no email, no password. Which also means no recovery: clear your browser and you lose the ability to confirm on your own card.
- No editing someone else's card, ever.

## Layout

```
api/app.js          the whole backend, one function
assets/css/site.css theme and components
assets/js/app.js    client: lists, card, contributions, dares
index.html          hero, live board, how it works, rules, FAQ
bills.html          every open card
demand.html?id=     one card: pay panel, contributions, dares
satisfied.html      closed cards, kept as proof
post.html           the submission form
faq.html            the rules in full
```

## Run it

```bash
npm install
npx vercel dev      # functions + static
```

Deployed on Vercel, linked to this repo, production branch `main`: a push to `main` deploys.

## Credits

Fonts: Bricolage Grotesque, Inter, IBM Plex Mono (SIL OFL, via Google Fonts). Emoji stickers: [Twemoji](https://github.com/jdecked/twemoji), CC-BY 4.0.

Money moves directly between people on UPI. We never hold, reverse or guarantee it. Everything on a card is public by design: name, amount, purpose, UPI ID or QR, and the screenshots attached.
