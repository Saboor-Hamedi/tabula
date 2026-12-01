Redesign the web app's UI to match **Lumina v2.3.0's clean, bright "Islands" desktop aesthetic** (`image_97d284.png`), keeping all existing CSV/Excel data, chat, and Studio Notes functionality intact:

**1. Light "Islands" Surface Architecture & Palette:**

* Set the outer app frame background to a cool soft gray (`#EEF1F5`) so every main panel floats as a crisp white "Island" card (`#FFFFFF`, `border-radius: 12px`, `border: 1px solid #E2E8F0`, subtle elevation shadow `0 2px 10px rgba(15, 23, 42, 0.04)`).
* Use a clean monospace or crisp geometric sans-serif font stack (`JetBrains Mono` / `Inter`) for headings, input prompts, and metadata.

**2. Top Command Header (`#EEF1F5` Frame):**

* Keep the left and right sidebar toggle buttons on the far edges (`#E2E8F0` hover state, `border-radius: 8px`).
* Add a centered Lumina-style command search pill (`Search datasets, notes, or ask anything...` with a right-aligned `Ctrl + P` hint) styled with `#E4E8EE` / `#FFFFFF` fill, `10px` radius, and muted `#64748B` icon/text.

**3. Left Sources Island Panel (`#FFFFFF` Card):**

* Add a rounded search input (`Search sources...`, `#F4F6F8` fill, `8px` radius) at the top of the card.
* Replace the wide `Front page` / `Lumina` buttons with a full-width recessed segmented pill bar (`background: #F1F5F9`, `padding: 3px`, `border-radius: 8px`) where the active tab (`Front page` or `Lumina`) is an elevated white/soft-slate pill (`#E2E8F0` / `#FFFFFF`).
* Style the `SOURCES` section header with an uppercase muted count (`0 SOURCES`, `11px`, `font-weight: 600`, `#64748B`) alongside compact icon actions (`+ Add Source`).
* Render uploaded CSV/Excel files in a clean IDE-style tree list with blue/teal file icons, `13px` `#1E293B` titles, and soft `#F1F5F9` row hover highlights.
* Update the bottom-left footer bar (on the `#EEF1F5` outer frame) to display the circular user avatar, `saboorhamedi49...` in `#334155`, a soft translucent emerald `Admin` badge (`background: rgba(16, 185, 129, 0.12); color: #059669`), and a muted settings gear icon.

**4. Center AI Workspace & Floating Lumina Composer (`#FFFFFF` Card):**

* Add a subtle top tab strip inside the center island (active tab underlined with a `2px solid #3B82F6` blue indicator and close `×` button, plus split-pane icons on the top right).
* Center the hero welcome state vertically:
* Bold monospace/display heading (`What would you like to explore?`, `24px`, `#0F172A`, tight tracking).
* Directly below it, render **Lumina's signature floating white composer card** (`max-width: 680px`, `background: #FFFFFF`, `border: 1px solid #E2E8F0`, `border-radius: 16px`, soft ambient shadow `0 10px 30px rgba(15, 23, 42, 0.07)`):
* Top area: clean borderless textarea (`Ask a question to explore the workspace, or drop a CSV / Excel file...` in `#64748B` monospace).
* Bottom toolbar row: `+` attach trigger, compact dropdown pills (`Mode ⌄`, `Model ⌄` in `#64748B`), and right-aligned mic + send icons.


* Below the floating composer, render a **2×2 grid of starter action cards** (`background: #FFFFFF`, `border: 1px solid #E2E8F0`, `border-radius: 12px`, `padding: 14px 16px`, hover border `#CBD5E1`):
* Each card features a small colored icon + bold `13px` title on line 1, and a 2-line muted `#64748B` description underneath (e.g., *Summarize Dataset*, *Find Anomalies*, *Generate Chart*, *Synthesize Insights*).





**5. Right Studio Island Panel (`#FFFFFF` Card):**

* Wrap the `Data | Notes | Results | Activity` tabs inside a recessed segmented pill track (`background: #F1F5F9`, `padding: 3px`, `border-radius: 8px`) with a crisp elevated `#FFFFFF` active pill (`box-shadow: 0 1px 3px rgba(0,0,0,0.06)`).
* Style `+ New note` as a subtle pill button (`#F8FAFC`, `border: 1px solid #E2E8F0`), and style the `Studio Notes` empty state with a soft translucent teal icon container (`rgba(20, 184, 166, 0.1)`), `#0F172A` heading, and `#64748B` body copy.
