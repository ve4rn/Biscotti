const FR_TIMEZONE = "Europe/Paris";

export function getFranceLocalDate(date = new Date()): Date {
    return new Date(date.toLocaleString("en-US", { timeZone: FR_TIMEZONE }));
}

export function getFranceDayAnchorUTC(date = new Date()): Date {
    const fr = getFranceLocalDate(date);
    return new Date(Date.UTC(fr.getFullYear(), fr.getMonth(), fr.getDate()));
}

export function getNextMidnightInFrance(fromDate: Date = new Date()): Date {
    const paris = getFranceLocalDate(fromDate);
    paris.setDate(paris.getDate() + 1);
    paris.setHours(0, 0, 0, 0);
    return paris;
}

export function isMidnightInFrance(date: Date): boolean {
    const paris = getFranceLocalDate(date);
    return paris.getHours() === 0 && paris.getMinutes() === 0;
}

export function formatDiscordRelativeTime(dateOrMs: Date | number): string {
    const ms = dateOrMs instanceof Date ? dateOrMs.getTime() : dateOrMs;
    return `<t:${Math.floor(ms / 1000)}:R>`;
}
