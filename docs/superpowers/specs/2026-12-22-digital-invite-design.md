# Digital invite: short design

**Why:** couples can share an RSVP link or a bare QR code, but have no finished invite to send guests.

**What:** a portrait PNG (1080×1920) in the app's cream and gold style, previewed in the RSVP tab, then downloaded or shared.

- **General invite** (toolbar): "Dear family and friends," and one QR code labelled **Wedding Site**.
- **Specialized invite** (guest row): "Dear <name>,", the same QR code, plus the guest's own labelled **RSVP here**.
- **Wedding Site** opens `/wedding/<slug>`, which has its own RSVP button. **RSVP here** opens `/rsvp?token=…`.
- Labels sit below the codes. Date and venue only: event times could reveal events a guest isn't invited to.
- Without both names or a wedding page URL there is nothing valid to send, so the modal says what to fill in. An unpublished page only warns.

**Not included:** randomized messages (dropped), automatic sending, bulk download.

**Approaches:** drawing on a canvas in the browser (chosen) keeps personal links off outside services and gives a picture any chat app accepts. A hosted invite page needs hosting and another public route. Email misses guests with no address on file.
