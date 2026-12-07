# SAP Locations — live quiz

A Kahoot-style quiz for a remote or hybrid team retro. The host shares one screen. Everyone else joins on a phone, picks a city, and — if reflections are on — writes a short anonymous note after each reveal. The host screen shows the photos, a live vote count, the answer, a bar chart, the fun fact, the leaderboard, and a word cloud.

There is no server to run and no account to create. The site is static. The **host browser is the authority**: it holds the scores and decides when to reveal. Phones only send votes and notes.

## Run it on your laptop

```bash
npm install
npm run dev
```

Open http://127.0.0.1:4317 for the host. The player page is `play.html`. A localhost QR code only works on that same computer. For the retro, publish the site and open the public address.

`npm test` checks scoring. `npm run e2e` runs a host and two phones in headless Chrome against whatever is already serving on port 4317.

## Publish on GitHub Pages

This includes GitHub Enterprise Pages. Everything the site loads (script, CSS, photos, quiz file) uses relative paths, so a project site under `/org/repo/` works.

1. Create an empty repository on your SAP GitHub (Enterprise or github.com).
2. In this project run `npm install`, then `npm run build`. The site is written to `docs/`, including `.nojekyll`.
3. Push the project, **including the `docs/` folder**, to that repository’s `main` branch.
4. In the repository open **Settings → Pages → Build and deployment → Deploy from a branch**. Choose branch `main` and folder `/docs`, then save.
5. Open the Pages URL the settings page shows. Share **that** browser tab as the host. The QR code and the short code use the same address, so phones can open it.

Check the URL from a phone on mobile data before the meeting. If it only loads on the SAP network or VPN, people off that network cannot join. Either everyone stays on the VPN, or put the same `docs/` folder on a public GitHub.com Pages repo.

## How the live link works

Two channels run at once. Either one is enough.

- **Relay (the one that usually works on an office network).** Phones and the host exchange small JSON messages through a public MQTT broker over secure websockets, port 443: HiveMQ first (`wss://broker.hivemq.com:8884/mqtt`), then EMQX (`wss://broker.emqx.io:8084/mqtt`) if the first one fails. The broker does not keep score. It only forwards messages. The host publishes the room state; phones publish joins, votes, and notes.
- **Direct.** The host also opens a [PeerJS](https://peerjs.com/) id on the free public broker `0.peerjs.com`. Phones try a WebRTC data channel to that id. Nothing is installed.

The join link does not ask anyone to pick a mode. A phone sends on whichever channel is up. The host ignores a second copy of the same vote.

Keep the host tab in the foreground. Refreshing it resumes the same room in that browser. “New code” closes the old room.

## SAP network, VPN, and the fallback

WebRTC needs UDP and a STUN server (PeerJS uses Google’s public STUN). There is no TURN server here, because a reliable TURN relay needs an account. On the SAP VPN and on many office firewalls the direct channel simply never connects. That is expected.

The relay uses ordinary HTTPS websockets, which most proxies allow. If the status pills say **Relay down** and **Direct unavailable**:

1. Reload once.
2. If it is still down, move the host laptop and the phones onto a phone hotspot or mobile data, then reload. Both sides have to reach the same channel.
3. Confirm the Pages URL itself opens on the phone. A relay cannot help if the HTML never loads.

Room traffic is not end-to-end encrypted. The code is unlisted, not secret, and the broker is public. Don’t type anything sensitive into a reflection. Answers are anonymous on the host screen: the cloud and the list show the words, not the nickname.

## Scoring

A correct city is **1,000** points. Up to **500** more if the vote reaches the host within 20 seconds of the question opening; the bonus falls to zero at 20 seconds. A late correct answer is still worth 1,000. Wrong answers score nothing. The first vote from a phone is the one that counts.

## The ten stops

The rounds are the original quiz, in this order: St. Ingbert, Walldorf, Palo Alto, Bengaluru, São Leopoldo, Shanghai, Prague, Bucharest, Budapest, Barcelona. Each stop keeps that file’s photos, city options, fact, photo credit, and reflection prompt. A–D is one shared order for the host and every phone, so the right answer is not always the first button. Reflections are on by default. The end screen keeps a word cloud for every stop. “Show the list” on a reveal shows the anonymous answers in full.

To import the HTML again after an edit:

```bash
npm run import -- path/to/sap-locations-quiz-en.html
npm run build
```

The importer reads a `rounds-data` JSON block, a `rounds = [...]` array (including embedded base64 images), or sections with option buttons and `data:` images. Then push `docs/` again.

## Before the meeting

Do this the day before, from the laptop you will share and from a phone.

1. Open the Pages URL on the phone with the SAP VPN **off**, on mobile data. If the page does not load, the site is only reachable on the SAP network. Either everyone joins on the VPN, or publish the same `docs/` folder to a public GitHub.com Pages repo and use that URL.
2. On the laptop, open the host screen and wait until the pill says **Relay on**. If it stays on **Relay down**, that network is blocking the public broker.
3. Join once from the phone. Your nickname should appear on the host. If it never does, turn on a phone hotspot, connect both the laptop and the phone to it, and reload both pages.
4. Leave **Direct** alone if it says unavailable. That path is WebRTC, and the SAP VPN usually blocks it. The relay is the one that works on port 443.
5. Keep the host tab in the foreground for the whole retro. Refreshing that same tab resumes the room. Closing it and opening a new window starts a new code.

## What to click

**Host.** Open the lobby, leave “Our 2026 journey” on if you want the word clouds, wait until nicknames appear, start. `R` reveals. `N` goes to the next stop. On the last reveal, “See the journey” opens the final board and the recap.

**Phone.** The QR code opens the join page with the code filled in. Enter a nickname, tap A–D once, then the short prompt after the reveal.
