export default class ConsoleMessage {
    type: 'Warn' | 'Error' | 'Info' | 'Success' | 'Debug';
    message: string;
    constructor (type: 'Warn' | 'Error' | 'Info' | 'Success' | 'Debug', message: string) {
        this.type = type;
        this.message = message;
        this.log();
    }
    private log (): void {
        const successColor = '\u001b[32m';
        const errorColor = '\u001b[31m';
        const infoColor = '\u001b[36m';
        const warningColor = '\u001b[33m';
        const debugColor = '\u001b[35m';
        const resetColor = '\u001b[0m';
        switch (this.type) {
            case 'Warn':
                console.log(warningColor + "[Warn]" + resetColor + ` ${this.message}`);
                break;
            case 'Error':
                console.log(errorColor + "[Error]" + resetColor + ` ${this.message}`);
                break;
            case 'Info':
                console.log(infoColor + "[Info]" + resetColor + ` ${this.message}`);
                break;
            case 'Success':
                console.log(successColor + "[Success]" + resetColor + ` ${this.message}`);
                break;
            case 'Debug':
                console.log(debugColor + "[Debug]" + resetColor + ` ${this.message}`);
                break;
        }
    }
}