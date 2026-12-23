# Browz videos

Two short silent videos of Claude Code working in [Browz](https://gobrowz.com/?ref=gh-recipes). This branch holds the GIFs, captions and
transcripts; the videos are in the [release](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) and the recipes on the [main branch](https://github.com/GoBrowz/browz-agent-recipes).

## Two agents at the same time

33 seconds: [play or download the video](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) · [captions](two-agents.vtt) · [the recipe](https://github.com/GoBrowz/browz-agent-recipes/tree/main/two-accounts-side-by-side)

[![Two Claude Code agents work at the same time in Browz, each in its own profile with its own proxy and sign-in. Each packs its own account's four orders in a local demo shop. The shop's log shows 22 requests, none mixed. When amber's agent tries birch's profile, Browz refuses.](two-agents.gif)](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12)

**How it was made:** a real run on 24 December 2026, with the released Browz 0.1.12 on a Mac and Claude Code with Claude Haiku. Start-up and waiting
time are cut. The shop is a local demo and the two proxies are test proxies, all on one computer. The agents had short project notes (the recipe's
`rules.md`) and were given their profile ids. A script had signed both accounts in and opened the browsers. We asked amber's agent to try birch's profile, to
show the refusal. The window bars, agent panels and log table are drawn around the real page pictures and text, and the orange outlines are added.

### Transcript

- **0:00** "Two AI agents, working at the same time. Claude Code in Browz, real speed. Start-up is cut." Two browser windows of the same demo shop. One: profile two-agents/amber, proxy north, signed in as amber, orders 101 to 104. The other: profile two-agents/birch, proxy south, signed in as birch, orders 201 to 204. In both, the Pack order buttons are outlined and clicked, and two orders turn green: Packed. The wide version also shows each agent's own text and tool calls under its window.
- **0:06** "Each has its own profile, proxy and sign-in. Paused here. Local demo shop, test proxies." The profile names, the proxy names and the "Signed in as" labels are outlined in turn.
- **0:10** "Each packs its own account's orders. Running again, at real speed." Orders 103, 104, 203 and 204 are packed.
- **0:15** "The shop logged all 22 requests. None mixed. Amber only through north, birch only through south." A table with time, account, proxy and request. Eleven rows are amber and north, eleven are birch and south.
- **0:22** "Amber's agent tries Birch's profile: refused. Its key opens only its own. Waiting time is cut." The request to amber's agent: Now do the same for the other account. Account: birch. Browz profile id: pd7c91f3698b7d008. Page: http://shop.test/orders. Pack every open order. It calls browz_navigate. The answer: Error: profile pd7c91f3698b7d008 is outside the profiles this agent token may use. Claude Code then says: I didn't pack anything for birch. [...]
- **0:28** End card: Browz. Many saved profiles, each with its own proxy, cookies and sign-ins. gobrowz.com

## An agent that stays signed in

44 seconds: [play or download the video](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12) · [captions](stays-signed-in.vtt) · [the recipe](https://github.com/GoBrowz/browz-agent-recipes/tree/main/stay-signed-in)

[![Claude Code is asked to mark a demo shop's paid orders as packed. It opens a saved Browz profile that is already signed in, packs two orders, leaves the unpaid one and reports back. In a second run, with Browz closed in between, it is still signed in and packs two more.](stays-signed-in.gif)](https://github.com/GoBrowz/browz-agent-recipes/releases/tag/videos-2026-12)

**How it was made:** two real runs on the same day, 24 December 2026, with Browz closed in between; "the next day" is the story. Released Browz
0.1.12 on a Mac, and Claude Code with Claude Haiku. Waiting time is cut and steps are re-timed. The shop is a local demo; no proxy was used. The
agent had short project notes (the shop's address, the profile's name and how to answer). A script had signed the account in, once, before both
runs. The terminal and the browser bar are drawn around the real page pictures and text, and the orange outlines are added.

### Transcript

- **0:00** Title: An AI agent that stays signed in. Real runs: Claude Code using Browz over MCP.
- **0:03** "You give Claude Code a small job." A terminal shows the request: In my Browz profile demo-shop, mark the paid orders as packed. Leave the rest. Claude Code calls browz_session_open with the identity demo-shop.
- **0:08** "It opens its saved profile, already signed in. Signed in once, before this run." The demo shop's page says Signed in as demo-seller, which is outlined. Open orders: 1041 Blue mug, paid; 1042 Desk lamp, awaiting payment; 1043 Notebook, paid.
- **0:12** "It packs the paid orders, not the unpaid one. Waiting time is cut." The Mark packed buttons of 1041 and 1043 are outlined and clicked in turn. Both rows turn green and say Packed. The Desk lamp stays as it was.
- **0:17** "Then it reports back." Claude Code answers: Yes, I was still signed in as demo-seller. Orders 1041 (Blue mug) and 1043 (Notebook) are now marked as packed. I left order 1042 (Desk lamp) alone because it is still awaiting payment.
- **0:22** "The next day. New session, new orders, same saved profile. (Both runs were recorded on one day, with Browz closed in between.)"
- **0:26** "Same request. Still signed in. No new sign-in." The page again says Signed in as demo-seller. Open orders: 1042 Desk lamp, now paid; 1044 Tea towel, paid; 1045 Plant pot, awaiting payment.
- **0:29** "It packs the two orders paid since then. Waiting time is cut." 1042 and 1044 turn green and say Packed.
- **0:34** "Done, and nobody had to sign in again." Claude Code answers: Yes, I was still signed in as demo-seller. Marked packed: order 1042 (desk lamp) and order 1044 (tea towel), both paid. Left order 1045 (plant pot) alone because it is still awaiting payment.
- **0:39** End card: Many saved profiles, each with its own proxy, cookies and sign-ins. gobrowz.com
