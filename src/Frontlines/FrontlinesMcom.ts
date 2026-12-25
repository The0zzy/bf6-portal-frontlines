import { getEnemyTeam } from "./FrontlinesConfig.ts";
import { sendNotification } from "./FrontlinesUtils.ts";

export class FrontlinesMcom {
    readonly id: number;
    readonly owner: mod.Team;
    readonly mcom: mod.MCOM;
    private _destroyed: boolean = false;
    private _armed: boolean = false;

    constructor(mcom: mod.MCOM, owner: mod.Team, fuseTime: number) {
        this.id = mod.GetObjId(mcom);
        this.owner = owner;
        this.mcom = mcom;
        mod.SetMCOMOwner(this.mcom, this.owner);
        mod.SetMCOMFuseTime(this.mcom, fuseTime);
    }

    get destroyed(): boolean {
        return this._destroyed;
    }

    get armed(): boolean {
        return this._armed && !this._destroyed;
    }

    arm(): void {
        if (!this._destroyed) {
            this._armed = true;
        }
    }

    disarm(): void {
        this._armed = false;
    }

    destroy(): void {
        if (this.destroyed) {
            return;
        }
        this._destroyed = true;
        // an MCOM can explode while armed, without a defuse event
        this._armed = false;

        sendNotification(this.owner, {
            icon: mod.WorldIconImages.Explosion,
            size: mod.GameEventNotificationSizes.Large,
            color: mod.GameEventNotificationColors.Enemy,
            message: mod.Message(mod.stringkeys.frontlines.teamDestroyedMCOM),
            objective: this.mcom,
        });
        sendNotification(getEnemyTeam(this.owner), {
            icon: mod.WorldIconImages.Explosion,
            size: mod.GameEventNotificationSizes.Large,
            color: mod.GameEventNotificationColors.Friendly,
            message: mod.Message(mod.stringkeys.frontlines.youDestroyedMCOM),
            objective: this.mcom,
        });
    }
}
