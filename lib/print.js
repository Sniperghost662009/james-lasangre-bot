const colors = {
    reset: "\x1b[0m",
    bright: "\x1b[1m",
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    cyan: "\x1b[36m",
    magenta: "\x1b[35m"
};

const timestamp = () => {
    const now = new Date();
    return `[${now.toLocaleTimeString()}]`;
};

export const cmd = (cmdName, user, id) => {
    console.log(`${colors.cyan}${timestamp()} 🎮 [CMD]${colors.reset} ${colors.bright}${cmdName}${colors.reset} | ${colors.yellow}${user}${colors.reset} (${id})`);
};

export const error = (cmdName, err) => {
    console.error(`${colors.red}${timestamp()} 💀 [ERROR]${colors.reset} en ${colors.bright}${cmdName}${colors.reset}: ${err}`);
};

export const sys = (msg) => {
    console.log(`${colors.magenta}${timestamp()} ⚙️ [SYSTEM]${colors.reset} ${msg}`);
};

export default { cmd, error, sys };
