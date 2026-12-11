/**
 * fetch() for the MusicRooms server that fails with a readable message when
 * the server can't be reached: no connection, or the proxy in front of it
 * answering for a server that is down. Screens show `error.message` as is.
 */
import { gatewayDown, SERVER_UNREACHABLE } from './serverErrors';

export class ServerUnreachableError extends Error {
    constructor() {
        super(SERVER_UNREACHABLE);
        this.name = 'ServerUnreachableError';
    }
}

export const serverFetch = async (input: string, init?: RequestInit): Promise<Response> => {
    let res: Response;
    try {
        res = await fetch(input, init);
    } catch {
        throw new ServerUnreachableError();
    }
    if (gatewayDown(res.status)) throw new ServerUnreachableError();
    return res;
};
