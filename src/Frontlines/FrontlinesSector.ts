import { FIRST_SECTOR_ID, LETTERS, neutralTeam } from './FrontlinesConfig.ts';

export abstract class FrontlinesSector {
    readonly sector: mod.Sector;
    readonly id: number;
    readonly areaTrigger: mod.AreaTrigger;
    readonly hq: mod.HQ;
    readonly letter: string;
    ownerTeam: mod.Team = neutralTeam();

    constructor(sector: mod.Sector, id: number, areaTrigger: mod.AreaTrigger, hq: mod.HQ) {
        this.sector = sector;
        this.id = id;
        this.areaTrigger = areaTrigger;
        this.hq = hq;
        this.letter = LETTERS[id - FIRST_SECTOR_ID];
    }

    setOwner(team: mod.Team): void {
        this.ownerTeam = team;
        this.updateHq();
    }

    // Only the owner may spawn here; a neutral (contested) sector has no spawn.
    protected updateHq(): void {
        if (mod.Equals(this.ownerTeam, neutralTeam())) {
            mod.EnableHQ(this.hq, false);
            return;
        }
        mod.SetHQTeam(this.hq, this.ownerTeam);
        mod.EnableHQ(this.hq, true);
    }

    enableSectorAndArea(enable: boolean): void {
        mod.EnableGameModeObjective(this.sector, enable);
        mod.EnableAreaTrigger(this.areaTrigger, enable);
    }

    getCaptureLockRemaining(): number {
        return 0;
    }

    getLabel(): mod.Message {
        return mod.Message(this.letter);
    }

    getConquerMessage(): mod.Message {
        return mod.Message(mod.stringkeys.frontlines.conquerSectorMSG, this.letter);
    }

    getLoseMessage(): mod.Message {
        return mod.Message(mod.stringkeys.frontlines.loseSectorMSG, this.letter);
    }

    /**
     * Sets this sector as the current one to be captured.
     */
    abstract activate(): void;

    /**
     * Returns whether this sector has been fully captured by a team.
     * Returns the team owning all capture points, or the neutral team if it hasn't been fully captured.
     */
    abstract isCapturedByTeam(): mod.Team;

    /**
     * Returns the capture progress (0-1) of the given team on this sector.
     */
    abstract getCaptureProgress(team: mod.Team): number;

    /**
     * Returns the number of capture points or MCOMs shown in the native objectives UI for this sector.
     */
    abstract getObjectiveCount(): number;
}
