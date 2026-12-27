# Versions
- 0.0.0  initial boot
- 0.0.1  actor data model
- 0.0.2  basic Fate Deck creation
- 0.0.3  flip button
- 0.0.4  player Decks.
- 0.0.5  Flips, Cheat and Discards.
- 0.0.6  Card Docks / Improved Card Display.
  - 0.0.6.1 First implementation of card dock
  - 0.0.6.2 GM Assignment Macro
  - 0.0.6.3 card dock pop out
  - 0.0.6.4 Improved Card Dock and have unique for fate/players.
  - 0.0.6.5 Improve Privacy of Decks / Unflipped Cards.
  - 0.0.6.6 Improved Card behaivior: Player can Discard Cards and Reshuffle Deck even if its not empty. (Resolved over GM Socket)
  - 0.0.6.7 Added Card Images for both chat and card docks. Also sligthly improved visiual display in the card-dock.
- 0.0.7 Conflict.
  - 0.0.7.0 Basic Conflict logic in the backend.
  - 0.0.7.1 Created visual selection for conflict resolution. Added Black Joker Logic
  - 0.0.7.2 Improved UI regarding pos/neg flips. Included Red Joker Logic & suit selection.
  - 0.0.7.3 Integrated cheating cards into a conflict and resolving them afterwards. 
  - 0.0.7.4 Resolving Conflict and posting in Chat. Added sprites for suits. 
  - 0.0.7.5Added GM socket arbitration to enforce one active structured Challenge Duel at a time.
- 0.0.8 Improved Charackter Sheet
  - 0.0.8.1 Started reworking Characktersheet. Updated Skill Tab with all non magic skills as well as calculating AV.
    - 0.0.8.1.1 Implemented Skill Test Action with dialog, allowing selectoin of TN and situational modfiierers.
    - 0.0.8.1.2 Connected Skill Test dialog with structured conflicts. Small visual updates. Fixed inconsistent naming of values/suits. 
    - 0.0.8.1.3 Applied negative flip cheat policy, fixed couple bugs and added structured conflict requireing just suits without tn.
    - 0.0.8.1.4 Added Suit requirements for SKill tests as well as display in the card choice window
    - 0.0.8.1.5 Added ability to customize skills in ragards to inherent flip/av/suit modifier as well as changing used aspect.
    - 0.0.8.1.6 Added ability to add Triggers in the customize skill window.
    - 0.0.8.1.7 Added Skill Trigger creation, suit-requirement detection, and available-trigger display in chat.
    - 0.0.8.1.8 Creating initial Trigger Decleration/Resolve. Timing and autmatic effect are left out. 
  - 0.0.8.2 Rework of the Main Tab as well as the consistent header. 
    - 0.0.8.2.1 Adding the creation of characteristics as tags to the characters 
    - 0.0.8.2.2 Syncing Wound counter from Main Tab / Combat Tab and allowing relative input (for setting negative numbers =-2
    - 0.0.8.2.3 Linked wounds to token and created an hp bar (going to -21).
    - 0.0.8.2.4 Enable Defense and Willpower tests from Main and Combat
    - 0.0.8.2.5 Use Fate flips for Initiative from the character sheet and combat tracker
  - 0.0.8.3 Usable attacks from the Combat tab
    - 0.0.8.3.1 Introduced an Edit Attack Dialog, connected Skills (including Triggers) to Attacks and a Damage Track.
    - 0.0.8.3.2 Damage flip calculation and resolution logic, including accuracy modifiers and Jokers.
    - 0.0.8.3.3 Damage flip dialog and clickable damage tracks.
    - 0.0.8.3.4 Connect (successful) attacks to damage flips via chat.
    - 0.0.8.3.5 Add/remove individual attacks, starting with one attack.
  - 0.0.8.4 NPC Actor
    - 0.0.8.4.1 Separate NPC actor type and data model and stop NPCs from automatic Twist Deck and hand creation.
      - 0.0.8.4.2 Basic NPC sheet with name, portrait, Wounds, Initiative and notes.  Token integration and combat tracker support similar to fated charackters.
  - 0.0.8.5 Magic
    - 0.0.8.5.1 Magic tab and Magical Skills
    ---- Current -----
    - 0.0.8.5.2 Multiple TN support
    - 0.0.8.5.3 Magical Theory and Grimoires
    - 0.0.8.5.4 Magia and Immuto
    - 0.0.8.5.5 Spell construction
    - 0.0.8.5.6 Spellcasting
    - 0.0.8.5.7 Saved Spells
    - 0.0.8.5.8 Manifested Powers
    - 0.0.8.5.9 Soulstone Usage
- 0.1.0 First usable table prototype
  

# Untracked Tasks
- improved charackter sheet.
  - Ability to pop out/Improve Talents. 
  - Create/Update Fatedeck from Characktersheet.
- Handle Multiple TN's 

# Untracked Ideas
- Items
- Charackter Creation
- Persuits
- - Undo Button
- Tokens and Conditions
- - Combat automation
- Automatically determine attack TN from targeted NPC.
- Apply damage to targeted actors with confirmation.
- Account for Armor and damage reduction.
- Automatic damage flip modifiers from weapons, talents and targets.
- Expand NPC sheet into a complete NPC stat card.

# Quality of Life
- If not enough cards to draw/flip automatically shuffle deck. 
- When adding cards to player have example of each of the 4 suits. 
- Currently there are two Conflict Types which seem similar but are diffrent and should probably be entangled
  - Conflict via the Card Docks
  - Conflict via Commands esp. through the charackter sheet.
- Indicate that a card has been cheated rather then selected more clearly in the chat window
- Indicate AV Suits same as TN suits in selecting card dialog as in 0.0.8.1.4
- delete player decks of deleted charackters

# Refractoring 
- Minimize time that active duals are active in order for a smoother hadnlign of multiple people flipping.
- Replace user-facing “Conflict” terminology with “Challenge Duel” or “Duel”.
  - Internal activeConflict naming can remain temporarily to avoid a risky broad refactor.
- Visual Design of Charackter Sheet
  - Skill Tables!
  - Attacks
    - Damage flip dialog: improve modifier representation.
- Standardize positive/negative flip iconography across dialogs.

# Future Upgrades
- Advanced Magic Automation
  - Automatic Magical Theory effects.
  - Advanced Immuto interactions.
  - Combined Spell.
  - Automatic Grimoire attunement decay.
  - Magical Shielding.
  - Ongoing spell effects and durations.
  - Counter-Spelling against active effects.
  - Automatic Soulstone charging.
  - Area and multi-target spell resolution.
  - Automatic condition application.
  - Healing flips and target application.
  - Magical compendiums.

# Known Issues:
## Major 
 - Cancel an unconfirmed structured conflict safely
 - Only GM can resolve conflicts.
## Minor
   - HP bar cant be set to negative from the token 
   - Having more then 4 Players (on 1080) the card docks overflow . 
   - Only GM can resolve ?

# Recomendations: