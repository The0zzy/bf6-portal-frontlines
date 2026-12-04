//#region Imports
import { Events } from 'bf6-portal-utils/events';
import { FIRST_SECTOR_ID, FIXED_HQ_TEAM1_ID, FIXED_HQ_TEAM2_ID, LAST_SECTOR_ID, MAX_CHILDREN_PER_SECTOR, MAX_SECTORS, MIN_SECTORS, childBaseId, frontlinesSettings, getEnemyTeam, hqAreaTriggerId, neutralTeam, sectorAreaTriggerId, sectorHqId, vehicleSpawnerBaseId } from './FrontlinesConfig.ts';
import { FrontlinesSector } from './FrontlinesSector.ts';
import { FrontlinesCaptureSector } from './FrontlinesCaptureSector.ts';
import { FrontlinesMcomSector } from './FrontlinesMcomSector.ts';
import { FrontlinesUI } from './FrontlinesUI.ts';
import { FrontlinesMcom } from './FrontlinesMcom.ts';
import { OutOfBounds } from '../OutOfBounds/OutOfBounds.ts';
//#endregion

export namespace Frontlines {

    //#region Data Structures
    interface PlayerData {
        captures: number,
        kills: number,
        deaths: number,
        assists: number
    }

    class FrontlinesError extends Error {
        constructor(message: string) {
            super(message);
            this.name = 'FrontlinesError';
        }
    }

    //#endregion

    //#region Global Variables

    const hq1AreaId: number = hqAreaTriggerId(FIXED_HQ_TEAM1_ID);
    const hq2AreaId: number = hqAreaTriggerId(FIXED_HQ_TEAM2_ID);

    let ui: FrontlinesUI | undefined;
    let outOfBounds: OutOfBounds | undefined;

    const playerDataMap: Map<number, PlayerData> = new Map();

    let lastElapsedSeconds: number = 0;
    // 0 when no MCOM sector is active; only read while the current sector is a FrontlinesMcomSector.
    let mcomAttackEndTime: number = 0;

    type FailureReason = 'attackTime' | 'reinforcements' | 'matchTime';
    // Failures requested while an MCOM is armed; resolved once no MCOM is armed.
    const pendingFailures: Set<FailureReason> = new Set();

    let currentSectorIndex: number = 0;

    let unitsRemainingTeam1: number = 200;
    let unitsRemainingTeam2: number = 200;

    const isNight: boolean = Math.random() < frontlinesSettings.nightProbability;

    let sectorsById: Map<number, mod.Sector> = new Map();
    let hqsById: Map<number, mod.HQ> = new Map();
    let areaTriggersById: Map<number, mod.AreaTrigger> = new Map();
    let mcomsById: Map<number, mod.MCOM> = new Map();
    let capturePointsById: Map<number, mod.CapturePoint> = new Map();
    const vehicleSpawnerIds: Set<number> = new Set();

    let sectors: FrontlinesSector[] = [];

    //#endregion

    //#region Helper Functions

    // Indexes a mod list by object ID. Optionally tracks duplicate IDs based on seen IDs.
    function indexById<T>(list: mod.Array, seenIds?: Set<number>, duplicateIds?: number[]): Map<number, T> {
        const result = new Map<number, T>();
        for (let i = 0; i < mod.CountOf(list); i++) {
            const obj = mod.ValueInArray(list, i);
            const id = mod.GetObjId(obj);
            if (seenIds?.has(id)) {
                duplicateIds?.push(id);
            }
            seenIds?.add(id);
            result.set(id, obj as T);
        }
        return result;
    }

    function spawnVOObject(): mod.VO {
        return mod.SpawnObject(mod.RuntimeSpawn_Common.SFX_VOModule_OneShot2D, mod.CreateVector(0, 0, 0), mod.CreateVector(0, 0, 0)) as mod.VO;
    }

    // one persistent VO object per team, spawned once in init(); concurrent VO lines per team need separate objects
    let voTeam1: mod.VO | undefined;
    let voTeam2: mod.VO | undefined;

    function playVO(team: mod.Team, event: mod.VoiceOverEvents2D, flag: mod.VoiceOverFlags): void {
        const vo = mod.Equals(team, mod.GetTeam(1)) ? voTeam1 : voTeam2;
        if (!vo) {
            console.log(`ERROR: playVO() - VO object for team is not spawned!`);
            return;
        }
        mod.PlayVO(vo, event, flag, team);
    }

    function getCapturePointVoiceFlag(capturePoint: mod.CapturePoint): mod.VoiceOverFlags {
        const voiceFlags = [
            mod.VoiceOverFlags.Alpha,
            mod.VoiceOverFlags.Bravo,
            mod.VoiceOverFlags.Charlie,
            mod.VoiceOverFlags.Delta,
            mod.VoiceOverFlags.Echo,
            mod.VoiceOverFlags.Foxtrot,
            mod.VoiceOverFlags.Golf,
            mod.VoiceOverFlags.Hotel,
            mod.VoiceOverFlags.India,
        ];
        const currentSector = getCurrentSector();
        if (!(currentSector instanceof FrontlinesCaptureSector)) {
            return mod.VoiceOverFlags.Alpha;
        }
        // voice flags follow the capture point order of the current sector (ID order)
        const index = currentSector.capturePoints.findIndex(point => mod.Equals(point, capturePoint));
        if (index < 0 || index >= voiceFlags.length) {
            return mod.VoiceOverFlags.Alpha;
        }
        return voiceFlags[index];
    }

    function getPlayerData(player: mod.Player | number): PlayerData {
        const playerId = typeof player === 'number' ? player : mod.GetObjId(player);
        let data = playerDataMap.get(playerId);
        if (!data) {
            data = { captures: 0, kills: 0, deaths: 0, assists: 0 };
            playerDataMap.set(playerId, data);
        }
        return data;
    }

    /**
     * Determines the winner team.
     * @returns the team that currently holds more territory; ties return the neutral team (team 0).
     */
    function getTimeLimitWinner(): mod.Team {
        const team1 = mod.GetTeam(1);
        const team2 = mod.GetTeam(2);

        const middleIndex = Math.floor(sectors.length / 2);
        if (currentSectorIndex < middleIndex) {
            return team2;
        } else if (currentSectorIndex > middleIndex) {
            return team1;
        }

        const activeSector = sectors[currentSectorIndex];
        if (!(activeSector instanceof FrontlinesCaptureSector)) {
            return mod.GetTeam(0);
        }

        const team1Points = activeSector.countCapturePointsOwnedBy(team1);
        const team2Points = activeSector.countCapturePointsOwnedBy(team2);
        if (team1Points !== team2Points) {
            return team1Points > team2Points ? team1 : team2;
        }

        return mod.GetTeam(0);
    }

    function isMcomArmed(): boolean {
        const currentSector = getCurrentSector();
        return currentSector instanceof FrontlinesMcomSector && currentSector.hasArmedMcom();
    }

    // Failures are deferred (overtime) while an MCOM is armed; the first request after it is disarmed resolves them.
    function requestFailure(reason: FailureReason): void {
        pendingFailures.add(reason);
        if (!isMcomArmed()) {
            resolveOvertime();
        }
    }

    function resolveOvertime(): void {
        if (pendingFailures.size === 0) return;

        const matchTimeUp = pendingFailures.has('matchTime');
        pendingFailures.clear();

        if (matchTimeUp) {
            mod.EndGameMode(getTimeLimitWinner());
        } else {
            // the attackers retreat by one sector, the defenders advance
            nextSector(getCurrentSector().ownerTeam);
        }
    }

    function updateTimerLabels(elapsedSeconds: number, timeLimitSeconds: number): void {
        if (pendingFailures.has('matchTime')) {
            ui?.setTimerOvertime();
        } else {
            ui?.setTimer(Math.max(0, timeLimitSeconds - elapsedSeconds));
        }

        if (!(getCurrentSector() instanceof FrontlinesMcomSector)) return;
        if (pendingFailures.has('attackTime') || pendingFailures.has('reinforcements')) {
            ui?.setAttackTimerOvertime();
        } else {
            ui?.setAttackTimeRemaining(Math.max(0, mcomAttackEndTime - elapsedSeconds));
        }
    }

    // Called every tick from OngoingGlobal; does the per-second work once per elapsed second.
    function updateMatchTimer(): void {
        const elapsedSeconds = Math.floor(mod.GetMatchTimeElapsed());
        if (elapsedSeconds === lastElapsedSeconds) return;
        lastElapsedSeconds = elapsedSeconds;

        const timeLimitSeconds = frontlinesSettings.timeLimit * 60;
        if (elapsedSeconds >= timeLimitSeconds) {
            requestFailure('matchTime');
        }
        if (getCurrentSector() instanceof FrontlinesMcomSector && elapsedSeconds >= mcomAttackEndTime) {
            requestFailure('attackTime');
        }

        updateTimerLabels(elapsedSeconds, timeLimitSeconds);
    }

    //#endregion

    //#region Gameplay Functions
    function updateSectorsState(): void {
        pendingFailures.clear();

        for (let i = 0; i < sectors.length; i++) {
            const sector = sectors[i];
            if (i === currentSectorIndex) {
                sector.activate()
            } else {
                sector.setOwner(i < currentSectorIndex ? mod.GetTeam(1) : mod.GetTeam(2));
            }
        }

        const current = getCurrentSector();

        if (current instanceof FrontlinesMcomSector) {
            mod.PlayMusic(mod.MusicEvents.Core_LastPhaseBegin);

            unitsRemainingTeam1 = frontlinesSettings.maxUnitsRemaining;
            unitsRemainingTeam2 = frontlinesSettings.maxUnitsRemaining;
            const attackSeconds = frontlinesSettings.mCOMAttackTime * 60;
            mcomAttackEndTime = Math.floor(mod.GetMatchTimeElapsed()) + attackSeconds;

            ui?.showUnitsRemaining(getEnemyTeam(current.ownerTeam), frontlinesSettings.maxUnitsRemaining, frontlinesSettings.maxUnitsRemaining);
            ui?.setAttackTimeRemaining(attackSeconds);
        }
        else {
            mcomAttackEndTime = 0;
            ui?.hideUnitsRemaining();
        }
        ui?.updateSectors(current);
        updateOutOfBoundsAreas();
    }

    // Each team may be in its own HQ, its own sectors, neutral sectors and the current sector; never in the enemy HQ.
    function updateOutOfBoundsAreas(): void {
        for (const team of [mod.GetTeam(1), mod.GetTeam(2)]) {
            const isTeam1 = mod.Equals(team, mod.GetTeam(1));
            const allowed = [isTeam1 ? hq1AreaId : hq2AreaId];
            for (let i = 0; i < sectors.length; i++) {
                const owner = sectors[i].ownerTeam;
                if (i === currentSectorIndex || mod.Equals(owner, neutralTeam()) || mod.Equals(owner, team)) {
                    allowed.push(mod.GetObjId(sectors[i].areaTrigger));
                }
            }
            outOfBounds?.setTeamAreas(team, allowed, [isTeam1 ? hq2AreaId : hq1AreaId]);
        }
    }

    function getCurrentSector(): FrontlinesSector {
        return sectors[currentSectorIndex];
    }

    function startGame(): void {
        currentSectorIndex = Math.floor(sectors.length / 2);
        updateSectorsState();
    }

    // Arrow notification for the MCOM sector in play; each team gets its own sub-message.
    function sendLastStandNotification(sector: FrontlinesMcomSector, attacker: mod.Team): void {
        const activeMcom = sector.mcoms.find(mcom => !mcom.destroyed);
        const sendTo = (receiver: mod.Team, subMessage: mod.Message): void => {
            const notification = mod.CreateGameEventNotificationData();
            mod.SetIconForGameEventNotificationData(notification, mod.WorldIconImages.BombArmed);
            mod.SetSizeForGameEventNotificationData(notification, mod.GameEventNotificationSizes.XLarge);
            mod.SetColorForGameEventNotificationData(notification, mod.GameEventNotificationColors.Friendly);
            mod.SetStyleForGameEventNotificationData(notification, mod.GameEventNotificationStyles.Arrows);
            if (activeMcom) {
                mod.SetObjectiveForGameEventNotificationData(notification, activeMcom.mcom);
            }
            mod.SetMessageForGameEventNotificationData(notification, mod.Message(mod.stringkeys.frontlines.lastStandMSG), subMessage);
            mod.SendGameEventNotification(notification, receiver);
        };
        sendTo(attacker, mod.Message(mod.stringkeys.frontlines.lastStandAttackMSG));
        sendTo(getEnemyTeam(attacker), mod.Message(mod.stringkeys.frontlines.lastStandDefendMSG));
    }

    function nextSector(team: mod.Team): void {
        mod.PlayMusic(mod.MusicEvents.Core_PhaseBegin);

        const conquerNextSectorMessage: mod.Message = mod.Message(mod.stringkeys.frontlines.conquerNextSectorMSG);
        const defendNextSectorMessage: mod.Message = mod.Message(mod.stringkeys.frontlines.defendNextSectorMSG);
        const sectorConquerMessage: mod.Message = getCurrentSector().getConquerMessage();
        const sectorLoseMessage: mod.Message = getCurrentSector().getLoseMessage();
        const sectorConqueredNotification = mod.CreateGameEventNotificationData();
        mod.SetIconForGameEventNotificationData(sectorConqueredNotification, mod.WorldIconImages.Flag);
        mod.SetSizeForGameEventNotificationData(sectorConqueredNotification, mod.GameEventNotificationSizes.Large);
        mod.SetColorForGameEventNotificationData(sectorConqueredNotification, mod.GameEventNotificationColors.Friendly)
        mod.SetStyleForGameEventNotificationData(sectorConqueredNotification, mod.GameEventNotificationStyles.Normal);
        mod.SetMessageForGameEventNotificationData(sectorConqueredNotification, sectorConquerMessage, conquerNextSectorMessage);
        mod.SendGameEventNotification(sectorConqueredNotification, team);

        const sectorLostNotification = mod.CreateGameEventNotificationData();
        mod.SetIconForGameEventNotificationData(sectorLostNotification, mod.WorldIconImages.Flag);
        mod.SetSizeForGameEventNotificationData(sectorLostNotification, mod.GameEventNotificationSizes.Large);
        mod.SetColorForGameEventNotificationData(sectorLostNotification, mod.GameEventNotificationColors.Enemy)
        mod.SetStyleForGameEventNotificationData(sectorLostNotification, mod.GameEventNotificationStyles.Normal);
        mod.SetMessageForGameEventNotificationData(sectorLostNotification, sectorLoseMessage, defendNextSectorMessage);
        mod.SendGameEventNotification(sectorLostNotification, getEnemyTeam(team));

        // PlayVO requires a flag; the sector lines do not depend on it
        playVO(team, mod.VoiceOverEvents2D.SectorTakenAttacker, mod.VoiceOverFlags.Alpha);
        playVO(getEnemyTeam(team), mod.VoiceOverEvents2D.SectorTakenDefender, mod.VoiceOverFlags.Alpha);

        if (mod.Equals(team, mod.GetTeam(1))) {
            currentSectorIndex++;
        }
        else {
            currentSectorIndex--;
        }

        updateSectorsState();

        const newSector = getCurrentSector();
        if (newSector instanceof FrontlinesCaptureSector) {
            newSector.lockCapture(frontlinesSettings.nextSectorCaptureLockTime);
            ui?.updateSectorProgress(newSector);
        } else if (newSector instanceof FrontlinesMcomSector) {
            // shown 5 seconds after the sector captured notification
            mod.Wait(5).then(() => {
                if (getCurrentSector().id === newSector.id) {
                    sendLastStandNotification(newSector, team);
                }
            });
        }
    }
    //#endregion

    //#region Initialization
    /**
    * Sets up the match. Call from the OnGameModeStarted handler in index.ts.
    */
    export function init(): void {
        try {
            loadMapObjects();
            validateFixedObjects();
            createSectors();
        } catch (error) {
            console.log(error);
            mod.SendPortalLogToAdmin();
            mod.EndGameMode(mod.GetTeam(0));
            return;
        }

        if (Math.random() < frontlinesSettings.snowProbability) {
            // add snow effects

            mod.SpawnObject(
                mod.RuntimeSpawn_Common.EnvironmentDecalVolume_Winter_Event,
                mod.GetObjectPosition(sectors[0].sector),
                mod.CreateVector(0, 0, 0),
                mod.CreateVector(10000, 10000, 10000),
            )

            mod.AddUIContainer("snow_container", mod.CreateVector(0, 0, 0), mod.CreateVector(20000, 20000, 0), mod.UIAnchor.TopCenter);
            const snow_container = mod.FindUIWidgetWithName("snow_container");
            mod.SetUIWidgetBgColor(snow_container, mod.CreateVector(0, 0.4, 0.7));
            mod.SetUIWidgetBgAlpha(snow_container, 0.2);
            mod.SetUIWidgetBgFill(snow_container, mod.UIBgFill.Blur);
        }

        mod.LoadMusic(mod.MusicPackages.Core);
        voTeam1 = spawnVOObject();
        voTeam2 = spawnVOObject();

        lastElapsedSeconds = Math.floor(mod.GetMatchTimeElapsed());
        mod.SetGameModeTimeLimit(frontlinesSettings.timeLimit * 60 * 2);
        mod.SetScoreboardType(mod.ScoreboardType.CustomTwoTeams);
        mod.SetScoreboardHeader(
            mod.Message(mod.stringkeys.frontlines.team1),
            mod.Message(mod.stringkeys.frontlines.team2),
        )
        mod.SetScoreboardColumnNames(
            mod.Message(mod.stringkeys.frontlines.captures),
            mod.Message(mod.stringkeys.frontlines.kills),
            mod.Message(mod.stringkeys.frontlines.deaths),
            mod.Message(mod.stringkeys.frontlines.assists)
        );
        mod.SetScoreboardColumnWidths(40, 40, 40, 40);

        ui = new FrontlinesUI(sectors);
        ui.setTimer(frontlinesSettings.timeLimit * 60 - lastElapsedSeconds);

        outOfBounds = new OutOfBounds({
            gracePeriod: frontlinesSettings.outOfBoundsGracePeriod,
            overlayType: OutOfBounds.OverlayType.Hint,
            anchor: OutOfBounds.Anchor.BottomCenter,
            title: mod.Message(mod.stringkeys.frontlines.enemyTerritoryMSG),
            subtitle: () => mod.Message(mod.stringkeys.frontlines.spottedMSG),
            sound: false,
            spot: OutOfBounds.Spot.Minimap,
            penalty: OutOfBounds.Penalty.None,
        });

        setupHqs();
        startGame();

        registerEvents();

        outOfBounds.activate();

        // Players who joined before init never fire OnPlayerJoinGame.
        const existingPlayers = mod.GetAllPlayers();
        for (let i = 0; i < mod.CountOf(existingPlayers); i++) {
            handlePlayerJoinGame(mod.ValueInArray(existingPlayers, i) as mod.Player);
        }
    }

    /**
     * Loads the sectors, HQs, area triggers, MCOMs and capture points.
     * @throws {FrontlinesError} if there are duplicate IDs
     */
    function loadMapObjects(): void {
        const seenIds = new Set<number>();
        const duplicateIds: number[] = [];
        sectorsById = indexById<mod.Sector>(mod.GetAllSectors(), seenIds, duplicateIds);
        hqsById = indexById<mod.HQ>(mod.GetAllHQs(), seenIds, duplicateIds);
        areaTriggersById = indexById<mod.AreaTrigger>(mod.GetAllAreaTriggers(), seenIds, duplicateIds);
        mcomsById = indexById<mod.MCOM>(mod.GetAllMCOMs(), seenIds, duplicateIds);
        capturePointsById = indexById<mod.CapturePoint>(mod.GetAllCapturePoints(), seenIds, duplicateIds);

        if (duplicateIds.length > 0) {
            throw new FrontlinesError(`duplicate ID ${duplicateIds.join(', ')}`);
        }

        // spawners are not checked for duplicates, unplaced vehicles may share a default ID
        vehicleSpawnerIds.clear();
        const spawners = mod.GetAllVehicleSpawners();
        for (let i = 0; i < mod.CountOf(spawners); i++) {
            vehicleSpawnerIds.add(mod.GetObjId(mod.ValueInArray(spawners, i)));
        }
    }

    /**
     * Validates the fixed objects (HQs, area triggers).
     * @throws {FrontlinesError} if a fixed object is missing
     */
    function validateFixedObjects(): void {
        for (const hqId of [FIXED_HQ_TEAM1_ID, FIXED_HQ_TEAM2_ID]) {
            if (!hqsById.has(hqId)) {
                throw new FrontlinesError(`missing fixed HQ ${hqId}`);
            }
            if (!areaTriggersById.has(hqAreaTriggerId(hqId))) {
                throw new FrontlinesError(`missing HQ area trigger ${hqAreaTriggerId(hqId)}`);
            }
        }
    }

    /**
     * @returns the objects of a block (n = 0-7) keyed by ID
     */
    function getBlockObjects<T>(objects: Map<number, T>, baseId: number): Map<number, T> {
        const result = new Map<number, T>();
        for (let n = 0; n < MAX_CHILDREN_PER_SECTOR; n++) {
            const id = baseId + n;
            const obj = objects.get(id);
            if (obj) {
                result.set(id, obj);
            }
        }
        return result;
    }

    /**
     * @returns the first ID after a missing index in a block (n = 0-7), or undefined when contiguous
     */
    function findBlockGap(baseId: number, exists: (id: number) => boolean): number | undefined {
        let missingSeen = false;
        for (let n = 0; n < MAX_CHILDREN_PER_SECTOR; n++) {
            const id = baseId + n;
            if (!exists(id)) {
                missingSeen = true;
            } else if (missingSeen) {
                return id;
            }
        }
        return undefined;
    }

    interface SectorObjects {
        sector: mod.Sector;
        areaTrigger: mod.AreaTrigger;
        hq: mod.HQ;
    }

    /**
     * @returns a sector object, an area trigger and a sector HQ
     * @throws {FrontlinesError} if any of the objects are missing
     */
    function getSectorObjects(sectorId: number): SectorObjects {
        const sector = sectorsById.get(sectorId);
        if (!sector) {
            throw new FrontlinesError(`missing sector ${sectorId}`);
        }

        const areaTrigger = areaTriggersById.get(sectorAreaTriggerId(sectorId));
        if (!areaTrigger) {
            throw new FrontlinesError(`missing area trigger ${sectorAreaTriggerId(sectorId)}`);
        }

        const hq = hqsById.get(sectorHqId(sectorId));
        if (!hq) {
            throw new FrontlinesError(`missing sector HQ ${sectorHqId(sectorId)}`);
        }

        return { sector, areaTrigger, hq };
    }

    /**
     * @throws {FrontlinesError} if there are missing objects or the IDs have a gap
     */
    function createMcomSector(sectorId: number, owner: mod.Team): FrontlinesMcomSector {
        const objects = getSectorObjects(sectorId);

        const baseId = childBaseId(sectorId);
        const gapId = findBlockGap(baseId, id => mcomsById.has(id));
        if (gapId !== undefined) {
            throw new FrontlinesError(`MCOM ${gapId} has a gap before it`);
        }

        const mcomObjects = getBlockObjects(mcomsById, baseId);
        if (mcomObjects.size === 0) {
            throw new FrontlinesError(`missing MCOM ${baseId}`);
        }

        const mcoms: FrontlinesMcom[] = [];
        for (const mcom of mcomObjects.values()) {
            mcoms.push(new FrontlinesMcom(mcom, owner, frontlinesSettings.mCOMFuseTime));
        }

        return new FrontlinesMcomSector(objects.sector, sectorId, objects.areaTrigger, objects.hq, owner, mcoms);
    }

    /**
     * @throws {FrontlinesError} if there are missing objects or the IDs have a gap
     */
    function createCaptureSector(sectorId: number): FrontlinesCaptureSector {
        const objects = getSectorObjects(sectorId);

        const baseId = childBaseId(sectorId);
        const gapId = findBlockGap(baseId, id => capturePointsById.has(id));
        if (gapId !== undefined) {
            throw new FrontlinesError(`capture point ${gapId} has a gap before it`);
        }

        const capturePoints = getBlockObjects(capturePointsById, baseId);
        if (capturePoints.size === 0) {
            throw new FrontlinesError(`missing capture point ${baseId}`);
        }

        return new FrontlinesCaptureSector(objects.sector, sectorId, objects.areaTrigger, objects.hq, Array.from(capturePoints.values()));
    }

    /**
     * Builds the MCOM sectors and capture sectors.
     * @throws {FrontlinesError} if there are any errors
     */
    function createSectors(): void {
        // disable all sectors in case they are not meant for the frontlines game mode
        for (const sector of sectorsById.values()) {
            mod.EnableGameModeObjective(sector, false);
        }

        let sectorCount = 0;
        while (FIRST_SECTOR_ID + sectorCount <= LAST_SECTOR_ID && sectorsById.has(FIRST_SECTOR_ID + sectorCount)) {
            sectorCount++;
        }
        if (sectorCount < MIN_SECTORS) {
            throw new FrontlinesError(`missing sector ${FIRST_SECTOR_ID + sectorCount} (need ${MIN_SECTORS}-${MAX_SECTORS} sectors)`);
        }
        for (let sectorId = FIRST_SECTOR_ID + sectorCount; sectorId <= LAST_SECTOR_ID; sectorId++) {
            if (sectorsById.has(sectorId)) {
                throw new FrontlinesError(`sector ${sectorId} has a gap before it`);
            }
        }
        if (sectorCount > MAX_SECTORS) {
            throw new FrontlinesError(`sector count ${sectorCount} exceeds ${MAX_SECTORS}`);
        }
        if (sectorCount % 2 === 0) {
            throw new FrontlinesError(`sector count (${sectorCount}) must be odd`)
        }

        const lastSectorId = FIRST_SECTOR_ID + sectorCount - 1;

        for (let sectorId = FIRST_SECTOR_ID; sectorId <= lastSectorId; sectorId++) {
            const spawnerGapId = findBlockGap(vehicleSpawnerBaseId(sectorId), id => vehicleSpawnerIds.has(id));
            if (spawnerGapId !== undefined) {
                throw new FrontlinesError(`vehicle spawner ${spawnerGapId} has a gap before it`);
            }
        }

        const team1McomSector = createMcomSector(FIRST_SECTOR_ID, mod.GetTeam(1));
        const team2McomSector = createMcomSector(lastSectorId, mod.GetTeam(2));

        const captures: FrontlinesCaptureSector[] = [];
        for (let sectorId = FIRST_SECTOR_ID + 1; sectorId < lastSectorId; sectorId++) {
            captures.push(createCaptureSector(sectorId));
        }

        // left half belongs to team 1, right half to team 2, the middle sector (odd count) stays neutral
        const middleIndex = Math.floor(captures.length / 2);
        for (let i = 0; i < captures.length; i++) {
            if (i < middleIndex) {
                captures[i].ownerTeam = mod.GetTeam(1);
            } else if (i > middleIndex) {
                captures[i].ownerTeam = mod.GetTeam(2);
            }
        }

        sectors = [team1McomSector, ...captures, team2McomSector];

        // every sector stays visible and walkable for the whole match
        for (const sector of sectors) {
            sector.enableSectorAndArea(true);
        }
    }

    // Disables every HQ on the map (including ones not meant for frontlines), then enables the fixed HQs for their teams.
    // Sector HQs are enabled for their owner by the sectors themselves.
    function setupHqs(): void {
        for (const hq of hqsById.values()) {
            mod.EnableHQ(hq, false);
        }
        for (const [hqId, team] of [[FIXED_HQ_TEAM1_ID, mod.GetTeam(1)], [FIXED_HQ_TEAM2_ID, mod.GetTeam(2)]] as const) {
            const hq = hqsById.get(hqId)!;
            mod.SetHQTeam(hq, team);
            mod.EnableHQ(hq, true);
        }
    }

    function updateScoreboard(player: mod.Player, data: PlayerData): void {
        mod.SetScoreboardPlayerValues(player, data.captures, data.kills, data.deaths, data.assists);
    }

    //#endregion

    //#region Event Handlers
    function handleMCOMArmed(eventMCOM: mod.MCOM): void {
        const currentSector = getCurrentSector();
        if (currentSector instanceof FrontlinesMcomSector) {
            currentSector.armMcom(mod.GetObjId(eventMCOM));
        }
    }

    function handleMCOMDefused(eventMCOM: mod.MCOM): void {
        const currentSector = getCurrentSector();
        if (currentSector instanceof FrontlinesMcomSector) {
            currentSector.disarmMcom(mod.GetObjId(eventMCOM));
            if (!isMcomArmed()) {
                resolveOvertime();
            }
        }
    }

    function handleMCOMDestroyed(eventMCOM: mod.MCOM): void {
        const eventId = mod.GetObjId(eventMCOM);
        const currentSector = getCurrentSector();
        if (currentSector instanceof FrontlinesMcomSector) {
            currentSector.destroyMcom(eventId);
            ui?.updateSectorProgress(currentSector);
            if (mod.Equals(currentSector.isCapturedByTeam(), getEnemyTeam(currentSector.ownerTeam))) {
                console.log('MCOM sector has been captured by the enemy!');
                pendingFailures.clear();
                mod.EndGameMode(getEnemyTeam(currentSector.ownerTeam));
            } else if (!isMcomArmed()) {
                resolveOvertime();
            }
        } else {
            console.log(`ERROR: handleMCOMDestroyed() - Current sector is not a FrontlinesMcomSector!`);
        }
    }

    function handleCapturePointCaptured(eventCapturePoint: mod.CapturePoint): void {
        const currentSector = getCurrentSector();
        if (!(currentSector instanceof FrontlinesCaptureSector)) {
            console.log(`ERROR: handleCapturePointCaptured() - Current sector is not a FrontlinesCaptureSector!`);
            return;
        }
        const capturingTeam = mod.GetCurrentOwnerTeam(eventCapturePoint);
        if (!mod.Equals(capturingTeam, neutralTeam())) {
            mod.SetCapturePointNeutralizationTime(eventCapturePoint, frontlinesSettings.captureNeutralizationTime);

            // update captures stat
            const capturers = mod.GetPlayersOnPoint(eventCapturePoint);
            for (let i = 0; i < mod.CountOf(capturers); i++) {
                const player = mod.ValueInArray(capturers, i) as mod.Player;
                if (!mod.Equals(mod.GetTeam(player), capturingTeam)) continue;

                const playerData = getPlayerData(player);
                playerData.captures++;
                updateScoreboard(player, playerData);
            }

            // the last point of a sector takeover is silent; the sector taken VO plays in nextSector()
            if (!mod.Equals(neutralTeam(), currentSector.isCapturedByTeam())) {
                currentSector.setOwner(capturingTeam);
                nextSector(capturingTeam);
            } else {
                const voiceFlag = getCapturePointVoiceFlag(eventCapturePoint);
                playVO(capturingTeam, mod.VoiceOverEvents2D.ObjectiveCaptured, voiceFlag);
                playVO(getEnemyTeam(capturingTeam), mod.VoiceOverEvents2D.ObjectiveCapturedEnemy, voiceFlag);
                mod.EnableCapturePointDeploying(eventCapturePoint, true);
            }
        }
    }

    function handleOngoingGlobal(): void {
        updateMatchTimer();

        const currentSector = getCurrentSector();
        if (!(currentSector instanceof FrontlinesCaptureSector)) return;

        ui?.updateSectorProgress(currentSector);
    }

    function handlePlayerEarnedKill(eventPlayer: mod.Player, eventOtherPlayer: mod.Player, eventDeathType: mod.DeathType, eventWeaponUnlock: mod.WeaponUnlock): void {
        if (!mod.Equals(mod.GetTeam(eventPlayer), mod.GetTeam(eventOtherPlayer))) {
            const killer = getPlayerData(eventPlayer);
            killer.kills++;
            updateScoreboard(eventPlayer, killer);
        }
    }

    function handlePlayerEarnedKillAssist(eventPlayer: mod.Player, eventOtherPlayer: mod.Player): void {
        if (!mod.Equals(mod.GetTeam(eventPlayer), mod.GetTeam(eventOtherPlayer))) {
            const assister = getPlayerData(eventPlayer);
            assister.assists++;
            updateScoreboard(eventPlayer, assister);
        }
    }

    function handlePlayerJoinGame(eventPlayer: mod.Player): void {
        getPlayerData(eventPlayer);
        mod.SetRedeployTime(eventPlayer, frontlinesSettings.redeployTime);

        if (isNight && mod.IsPlayerValid(eventPlayer)) {
            mod.EnableScreenEffect(eventPlayer, mod.ScreenEffects.Night, true);
        }
    }

    function handlePlayerDeployed(eventPlayer: mod.Player): void {
        if (isNight && mod.IsPlayerValid(eventPlayer)) {
            mod.AddEquipment(eventPlayer, mod.Gadgets.Mask_NVG);
        }

        if (mod.Equals(mod.GetTeam(eventPlayer), mod.GetTeam(1))) {
            if (currentSectorIndex == sectors.length - 1) {
                if (unitsRemainingTeam1 > 0) {
                    unitsRemainingTeam1--;
                    ui?.setUnitsRemaining(unitsRemainingTeam1, frontlinesSettings.maxUnitsRemaining);
                }
                if (unitsRemainingTeam1 <= 0) {
                    requestFailure('reinforcements');
                }
            }
        } else {
            if (currentSectorIndex == 0) {
                if (unitsRemainingTeam2 > 0) {
                    unitsRemainingTeam2--;
                    ui?.setUnitsRemaining(unitsRemainingTeam2, frontlinesSettings.maxUnitsRemaining);
                }
                if (unitsRemainingTeam2 <= 0) {
                    requestFailure('reinforcements');
                }
            }
        }
    }

    function handlePlayerUndeploy(eventPlayer: mod.Player): void {
        mod.SetRedeployTime(eventPlayer, frontlinesSettings.redeployTime);
        const victim = getPlayerData(eventPlayer);
        victim.deaths++;
        updateScoreboard(eventPlayer, victim);
    }

    function handlePlayerLeaveGame(playerId: number): void {
        playerDataMap.delete(playerId);
    }

    /**
     * Checks for team switch conditions and switches the player's team if conditions are met.
     * @method checkTeamSwitchConditions
     * @param {mod.Player} eventPlayer - The player to check for team switch conditions
    */
    async function checkTeamSwitchConditions(eventPlayer: mod.Player): Promise<void> {
        if (!frontlinesSettings.enableTeamSwitch) return;
        if (mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsAISoldier)) return;
        if (!mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsAlive)) return;
        if (mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsZooming)
            && mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsCrouching)
            && mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsInteracting)
        ) {
            const newTeam = mod.Equals(mod.GetTeam(eventPlayer), mod.GetTeam(2)) ? mod.GetTeam(1) : mod.GetTeam(2);
            mod.UndeployPlayer(eventPlayer);
            mod.SetTeam(eventPlayer, newTeam);
        }
    }

    function registerEvents(): void {
        Events.OnMCOMArmed.subscribe(handleMCOMArmed);
        Events.OnMCOMDefused.subscribe(handleMCOMDefused);
        Events.OnMCOMDestroyed.subscribe(handleMCOMDestroyed);
        Events.OnCapturePointCaptured.subscribe(handleCapturePointCaptured);
        Events.OngoingGlobal.subscribe(handleOngoingGlobal);
        Events.OngoingPlayer.subscribe(checkTeamSwitchConditions);
        Events.OnPlayerEarnedKill.subscribe(handlePlayerEarnedKill);
        Events.OnPlayerEarnedKillAssist.subscribe(handlePlayerEarnedKillAssist);
        Events.OnPlayerJoinGame.subscribe(handlePlayerJoinGame);
        Events.OnPlayerDeployed.subscribe(handlePlayerDeployed);
        Events.OnPlayerUndeploy.subscribe(handlePlayerUndeploy);
        Events.OnPlayerLeaveGame.subscribe(handlePlayerLeaveGame);
    }

    //#endregion
}
