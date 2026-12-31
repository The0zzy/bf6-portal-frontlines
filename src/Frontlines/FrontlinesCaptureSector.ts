import { frontlinesSettings, neutralTeam } from './FrontlinesConfig.ts';
import { FrontlinesSector } from './FrontlinesSector.ts';

export class FrontlinesCaptureSector extends FrontlinesSector {
    readonly capturePoints: Array<mod.CapturePoint>;
    private lockEndTime: number = 0;

    constructor(sector: mod.Sector, id: number, areaTrigger: mod.AreaTrigger, hq: mod.HQ, capturePoints: Array<mod.CapturePoint>) {
        super(sector, id, areaTrigger, hq);
        this.capturePoints = capturePoints;
    }

    override setOwner(team: mod.Team): void {
        super.setOwner(team);
        for (const point of this.capturePoints) {
            mod.EnableGameModeObjective(point, false);
        }
    }

    activate(): void {
        this.ownerTeam = neutralTeam();
        mod.EnableHQ(this.hq, false);
        for (const point of this.capturePoints) {
            mod.EnableGameModeObjective(point, true);
            mod.SetCapturePointOwner(point, neutralTeam());
            mod.SetMaxCaptureMultiplier(point, 1);
        }
        mod.SetAllObjectivesUIEnabled(true);
        this.enableCapture(true);
    }

    /**
     * Lock all capture points in the sector.
     */
    lockCapture(seconds: number): void {
        this.lockEndTime = mod.GetMatchTimeElapsed() + seconds;
        this.enableCapture(false);
        void mod.Wait(seconds).then(() => this.enableCapture(true));
    }

    override getCaptureLockRemaining(): number {
        return Math.max(0, Math.ceil(this.lockEndTime - mod.GetMatchTimeElapsed()));
    }

    /**
     * Enable or disable capturing for all capture points in the sector.
     */
    private enableCapture(enable: boolean): void {
        for (const point of this.capturePoints) {
            mod.SetCapturePointCapturingTime(point, enable ? frontlinesSettings.captureTime : Number.POSITIVE_INFINITY);
            mod.SetCapturePointNeutralizationTime(point, enable ? 0 : Number.POSITIVE_INFINITY);
        }
    }

    // A point only counts once its owner is at 100% progress, so an ongoing capture or neutralization blocks the sector.
    isCapturedByTeam(): mod.Team {
        const seenOwner = mod.GetCurrentOwnerTeam(this.capturePoints[0]);
        for (const point of this.capturePoints) {
            const owner = mod.GetCurrentOwnerTeam(point);
            if (!mod.Equals(seenOwner, owner) || mod.GetCaptureProgress(point) < 1) {
                return neutralTeam();
            }
        }
        return seenOwner;
    }

    // Average progress over all capture points the team is currently progressing on.
    getCaptureProgress(team: mod.Team): number {
        let progressSum = 0;
        for (const point of this.capturePoints) {
            if (mod.Equals(mod.GetOwnerProgressTeam(point), team)) {
                progressSum += mod.GetCaptureProgress(point);
            }
        }
        return progressSum / this.capturePoints.length;
    }

    getObjectiveCount(): number {
        return this.capturePoints.length;
    }

    countCapturePointsOwnedBy(team: mod.Team): number {
        let count = 0;
        for (const point of this.capturePoints) {
            if (mod.Equals(mod.GetCurrentOwnerTeam(point), team)) {
                count++;
            }
        }
        return count;
    }
}
