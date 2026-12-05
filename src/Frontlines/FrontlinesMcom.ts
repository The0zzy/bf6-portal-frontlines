import { getEnemyTeam } from "./FrontlinesConfig";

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

        const mcomDestroyedNotification = mod.CreateGameEventNotificationData();
        mod.SetIconForGameEventNotificationData(mcomDestroyedNotification, mod.WorldIconImages.Explosion);
        mod.SetSizeForGameEventNotificationData(mcomDestroyedNotification, mod.GameEventNotificationSizes.Large);
        mod.SetColorForGameEventNotificationData(mcomDestroyedNotification, mod.GameEventNotificationColors.Friendly);
        mod.SetStyleForGameEventNotificationData(mcomDestroyedNotification, mod.GameEventNotificationStyles.Normal);
        mod.SetMessageForGameEventNotificationData(mcomDestroyedNotification, mod.Message(mod.stringkeys.frontlines.youDestroyedMCOM));
        mod.SetObjectiveForGameEventNotificationData(mcomDestroyedNotification, this.mcom);

        const mcomLostNotification = mod.CreateGameEventNotificationData();
        mod.SetIconForGameEventNotificationData(mcomLostNotification, mod.WorldIconImages.Explosion);
        mod.SetSizeForGameEventNotificationData(mcomLostNotification, mod.GameEventNotificationSizes.Large);
        mod.SetColorForGameEventNotificationData(mcomLostNotification, mod.GameEventNotificationColors.Enemy);
        mod.SetStyleForGameEventNotificationData(mcomLostNotification, mod.GameEventNotificationStyles.Normal);
        mod.SetMessageForGameEventNotificationData(mcomLostNotification, mod.Message(mod.stringkeys.frontlines.teamDestroyedMCOM));
        mod.SetObjectiveForGameEventNotificationData(mcomLostNotification, this.mcom);

        mod.SendGameEventNotification(mcomLostNotification, this.owner);
        mod.SendGameEventNotification(mcomDestroyedNotification, getEnemyTeam(this.owner));
    }
}
