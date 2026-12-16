# richShitt

Ek satire site: **apna bill daalo, bored billionaires swipe karke pay karte hain.**

Ye ek parody hai. Koi payment nahi hota, koi form submit nahi hota, koi data kisi server pe nahi jaata. Saare log, bills, brands aur amounts banaye hue hain.

## Kya hai isme

| Page | Kya karta hai |
| --- | --- |
| `index.html` | Hero, kaise chalta hai, live bill card, stat band, bill vs wish, gift slider, tiers, meme wall, brands, share cards, FAQ, final CTA |
| `bills.html` | Swipe deck: 8 bills, drag ya buttons, "Paisa do" sheet, payment ka mock, counter |
| `post.html` | Bill/wish form, review fee summary, submit pe "queue me" review state |
| `club.html` | Leaderboard, tier ladder, city boards, founding card, "Cleared by" feed |
| `faq.html` | Poora FAQ + rules + parody notice |

Interactions sab client-side hain: React/JS state, `localStorage` nahi, network calls nahi.

## Structure

```
.
├── index.html
├── bills.html
├── post.html
├── club.html
├── faq.html
├── assets
│   ├── css/site.css        theme + sab components
│   ├── js/site.js          nav, deck, sheet, form, counter
│   ├── fonts/              Bricolage Grotesque, Inter, IBM Plex Mono (OFL)
│   └── img/                generated photos + Twemoji SVGs
└── vercel.json
```

## Chalane ka tarika

Static site hai, koi build step nahi:

```bash
python3 -m http.server 8000
# ya
npx serve .
```

## Deploy

**Vercel** (koi config nahi chahiye, static output):

```bash
npx vercel deploy --prod
```

ya GitHub pe push karke Vercel dashboard se import kar lo — framework preset "Other", build command khaali, output directory `.`.

**GitHub Pages**: Settings → Pages → branch `main`, folder `/ (root)`.

## Theme

Source site ka layout language follow kiya gaya hai: kaala `#0A0A0A` ground, `#111110` cards with `#34322D` hairlines, Bricolage Grotesque display at weight 750 with tight tracking, Inter body, IBM Plex Mono for labels, huge two-tone headlines (ink + grey), rotated sticker pills, mono "Example/Checked" badges.

Copy, images, logo aur brand: sab original. Source site ka text, image ya logo use nahi hua.

## Credits

- Fonts: Bricolage Grotesque, Inter, IBM Plex Mono — SIL Open Font License, Google Fonts se.
- Emoji stickers: [Twemoji](https://github.com/jdecked/twemoji) by Twitter/X — CC-BY 4.0.
- Photos: AI-generated for this project, koi asli jagah ya vyakti nahi.

## Parody notice

richShitt ek satire/parody project hai. Kisi asli fundraising product ka hissa nahi, kisi company se affiliated nahi. Bored Billionaires Club se sirf layout aur theme ke level pe inspiration; unka text, images, logo ya brand asset use nahi hua. Saare naam, bills, brands aur messages kalpanik hain. Koi asli paisa mat bhejo kisi ko bhi is site ke naam pe.
