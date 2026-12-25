export interface NotificationOptions {
    icon: mod.WorldIconImages;
    size: mod.GameEventNotificationSizes;
    color: mod.GameEventNotificationColors;
    style?: mod.GameEventNotificationStyles;
    message: mod.Message;
    subMessage?: mod.Message;
    objective?: mod.CapturePoint | mod.MCOM;
}

export function sendNotification(receiver: mod.Player | mod.Team, options: NotificationOptions): void {
    const notification = mod.CreateGameEventNotificationData();
    mod.SetIconForGameEventNotificationData(notification, options.icon);
    mod.SetSizeForGameEventNotificationData(notification, options.size);
    mod.SetColorForGameEventNotificationData(notification, options.color);
    mod.SetStyleForGameEventNotificationData(notification, options.style ?? mod.GameEventNotificationStyles.Normal);
    if (options.subMessage) {
        mod.SetMessageForGameEventNotificationData(notification, options.message, options.subMessage);
    } else {
        mod.SetMessageForGameEventNotificationData(notification, options.message);
    }
    if (options.objective) {
        mod.SetObjectiveForGameEventNotificationData(notification, options.objective);
    }
    mod.SendGameEventNotification(notification, receiver);
}
