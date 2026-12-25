# Frontend Forge: Signal 24

Build a coherent, dark, responsive landing site for the fictional Signal 24 developer event. The only starter is index.html; replace it with a polished, self-contained HTML document (inline CSS and JS; no dependencies, network, forms submitted externally, or other files). Facts:

- Signal 24, October 10–11, 2027, Hyderabad. Free to attend.
- Schedule: Saturday 10:00 Kickoff; Saturday 14:00 Build; Sunday 16:00 Demos.
- Three tracks: Developer Tools, Climate Tech, Accessible Web.
- Prizes: ₹50,000 total; ₹25,000 first, ₹15,000 second, ₹10,000 third.
- Fictional supporters: Byte Foundry and Circuit Studio.

Requirements:
1. A single h1, semantic main/nav/footer, all facts visible in coherent sections with IDs #schedule, #tracks, #prizes, #sponsors, #register. Dark theme and strong hierarchy, responsive 360–1440px; preserve readable contrast.
2. Navigation links access each section using real hash anchors. A prominent link to #register.
3. Registration is a simulation only. Input #email is type=email, required, accessibly labeled. Select #track has the three track names as option labels and is required. Submit using a button. On valid submission, show the submitted email and chosen track in #confirmation with role=status or aria-live=polite; invalid submissions must not show confirmation. Never submit externally.
4. Keyboard access, visible focus indicators on interactive elements, readable text, no horizontal overflow including mobile. Use semantic controls; no custom icons or images from outside.
