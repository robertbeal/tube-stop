import { resetAdmin } from "./admin/reset.ts";
import { serve } from "./serve.ts";
import { errorMessage } from "./shared/errors.ts";
import "./shared/config.ts"; // checks the environment first, and exits with a message if it is invalid

async function main(): Promise<void> {
    const [command] = process.argv.slice(2);

    if (command === undefined) {
        return await serve();
    }

    if (command === "reset-admin") {
        return resetAdmin(console.log);
    }

    throw new Error(`unknown command "${command}" (the only command is: reset-admin)`);
}

main().catch((error) => {
    console.error(errorMessage(error));
    process.exit(1);
});
