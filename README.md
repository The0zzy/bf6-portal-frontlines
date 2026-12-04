# Battlefield 6 - Frontlines

This is a mod for Battlefield 6 that adds a new game mode called "Frontlines".

## Gameplay

In Frontlines, the map is divided into multiple sectors, each containing capture points. The first and last sectors have
MCOMs instead of capture points and mimic the base of each team. Teams advance through the sectors in a linear fashion,
capturing and contesting them to push the frontlines forward. Only one sector can be contested at a time. By capturing
all capture points within a sector, a team gains control over that sector and pushes the frontline forward.

### Sector Capture

In the opening stage, teams fight for the central sector of the map.  
Capture rate is a fixed time (no capture multiplier by the amount of players on point), while neutralize rate is
increased.

Once captured, another flag becomes available for capture after a 30-second delay. The entire play area is open at all
times, allowing for wide flanks, vanguard attacks on prospective flags, or booby-trapping of rear flags, but at risk of
leaving the currently-contested flag open for easy capture.

### Base Defense

If a team's rear sector is captured, players proceed to play a Rush subsection where MCOMs must be attacked or defended
at the team's base. The attacking team has a limited number of reinforcements and an attack phase (`mCOMAttackTime`,
10 minutes by default) to destroy the enemy MCOMs. Should the attacking team run out of reinforcements or time, the
defenders push back into the flag zone and Conquest-style play continues until either base sector is taken to resume
the Rush-style play.

### Win Conditions

Victory is earned upon successful destruction of all the enemy MCOMs. In case of reaching the time limit, the team
currently holding the most territory wins.

#### Overtime

In case the central sector is being contested when the time limit is reached, an indefinite overtime period begins until all capture progress on any capture point within the sector is 100%.

While an MCOM is armed, the attack phase does not end when its timer or the attacking team's reinforcements run out, nor does the match end when the time limit is reached. Overtime lasts until no MCOM is armed anymore, which happens when the armed MCOM is defused or destroyed. The attackers then retreat by one sector, or the match ends for the time limit. The engine's hard limit (twice the configured time limit) still applies.
