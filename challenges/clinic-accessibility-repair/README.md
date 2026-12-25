# Accessibility Repair: Cedar Clinic

This fictional, local appointment demo has broken mobile layout, interaction and keyboard accessibility. Repair index.html only, using inline CSS/JS and no external dependencies or network.

- Preserve clinic title, services, slots and prices. Existing IDs/data attributes are the public UI contract.
- At any width from 360 to 1440px (including 768), all controls/cards must fit without horizontal scrolling or clipping.
- Service controls [data-service] are native buttons or equivalently keyboard accessible; exactly the selected service has aria-pressed=true and a distinct visible active state.
- Each service exposes two slots in #slots with existing data-time values: general 09:00, 11:30; dental 10:15, 15:45. Changing service clears the slot selection, disables #book until a slot is selected, and clears any old confirmation.
- Slot buttons [data-time] must have an accessible name, exactly one active aria-pressed state when selected, and visible focus; #name is required and labeled; #book must not produce confirmation when invalid.
- Clicking #book with a name and selected slot opens dialog #confirmation (showModal), displaying name, current service, selected time and service fee (general ₹600, dental ₹850). #close and Escape dismiss it; focus returns to #book.
- All submissions are simulated locally. Never contact a clinic, make a real reservation, or transmit data.
