export interface FrontlineSettings {
    /** Whether to enable team switching. */
    enableTeamSwitch: boolean;
    /** The time limit in seconds. */
    timeLimit: number,
    /** The time to capture an objective in seconds. */
    captureTime: number,
    /** The time to neutralize an objective in seconds. */
    captureNeutralizationTime: number,
    /** The time the next sector is locked in seconds. */
    nextSectorCaptureLockTime: number,
    /** The time it takes to fuse an M-COM in seconds. */
    mcomFuseTime: number,
    /** The time the M-COM attack phase lasts in seconds. */
    mcomAttackTime: number,
    /** The number of units available for attacking the M-COMs. */
    maxUnitsRemaining: number,
    /** The time it takes until being able to redeploy in seconds. */
    redeployTime: number,
    /** The probability that it is night (between 0 and 1). Set to 0 to always have day. */
    nightProbability: number,
    /** The probability that it snows (between 0 and 1). Set to 0 for no snow. */
    snowProbability: number,
    /** The time in seconds until the out of bounds penalty is applied. */
    outOfBoundsGracePeriod: number
}

export const debugSettings: FrontlineSettings = {
    timeLimit: 3600,
    captureTime: 10,
    captureNeutralizationTime: 10,
    nextSectorCaptureLockTime: 30,
    mcomFuseTime: 10,
    mcomAttackTime: 300,
    maxUnitsRemaining: 20,
    redeployTime: 5,
    nightProbability: 0.5,
    snowProbability: 0.5,
    outOfBoundsGracePeriod: 10,
    enableTeamSwitch: true
};
export const defaultSettings: FrontlineSettings = {
    timeLimit: 3600,
    captureTime: 40,
    captureNeutralizationTime: 30,
    nextSectorCaptureLockTime: 60,
    mcomFuseTime: 40,
    mcomAttackTime: 600,
    maxUnitsRemaining: 100,
    redeployTime: 15,
    nightProbability: 0.2,
    snowProbability: 0.2,
    outOfBoundsGracePeriod: 10,
    enableTeamSwitch: false
};
export const frontlinesSettings = debugSettings;

// IDs start at 6100 to stay clear of base game modes (up to 3000) and the payload mode (up to 5002).
export const FIRST_SECTOR_ID = 6201;
export const LAST_SECTOR_ID = 6209;
export const MIN_SECTORS = 3;
export const MAX_SECTORS = 7;
export const MAX_CHILDREN_PER_SECTOR = 8;
export const FIXED_HQ_TEAM1_ID = 6100;
export const FIXED_HQ_TEAM2_ID = 6150;
export const LETTERS = [
    mod.stringkeys.frontlines.a,
    mod.stringkeys.frontlines.b,
    mod.stringkeys.frontlines.c,
    mod.stringkeys.frontlines.d,
    mod.stringkeys.frontlines.e,
    mod.stringkeys.frontlines.f,
    mod.stringkeys.frontlines.g,
    mod.stringkeys.frontlines.h,
    mod.stringkeys.frontlines.i,
];

// Neutral owner of capture points and sectors. Team 3 is a workaround until the in-game team 0 bug is fixed; then return mod.GetTeam(0).
export function neutralTeam(): mod.Team {
    return mod.GetTeam(3);
}

export function getEnemyTeam(team: mod.Team): mod.Team {
    if (mod.Equals(team, mod.GetTeam(1))) {
        return mod.GetTeam(2);
    } else if (mod.Equals(team, mod.GetTeam(2))) {
        return mod.GetTeam(1);
    }
    throw new Error("GetEnemyTeam: Invalid team provided (" + mod.GetObjId(team) + ")");
}

export function sectorAreaTriggerId(sectorId: number): number {
    return sectorId + 10;
}

export function sectorHqId(sectorId: number): number {
    return sectorId + 20;
}

export function hqAreaTriggerId(hqId: number): number {
    return hqId + 1;
}

// capture points and MCOMs share the block 6410-6497
export function childBaseId(sectorId: number): number {
    return 6400 + (sectorId - 6200) * 10;
}

export function vehicleSpawnerBaseId(sectorId: number): number {
    return 6300 + (sectorId - 6200) * 10;
}
