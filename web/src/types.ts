export type Arch = "photon" | "boson" | "hadron" | "lepton";

/** One hop on the wire, as the tap saw it. */
export interface TapEvent {
    id: number;
    t: number;
    kind: "req" | "res" | "hello";
    from: string;
    to: string;
    method?: string;
    path?: string;
    status?: number;
    label: string;
    /** The body's size on the wire, uncompressed. */
    bytes?: number;
    quiet?: boolean;
    sync?: boolean;
    arbiter?: boolean;
    reqId?: number;
    pdus?: Pdu[];
    toDevice?: { type: string; sender: string }[];
    detail?: unknown;
    /** A server was cut off from, or reconnected to, federation. */
    partition?: { server: string; on: boolean };
    headers?: Record<string, string>;
    body?: string;
    ms?: number;
}

export interface Pdu {
    event_id: string;
    type: string;
    sender: string;
    state_key?: string;
    prev_events: string[];
    prev_state_events?: string[];
    auth_events?: string[];
    depth?: number;
    content?: { membership?: string; locators?: { id?: string }[]; epoch?: number; base?: string; resolves?: string[] };
}

/** What a client pane reports about itself (posted from its iframe). */
export interface ClientReport {
    type: "cyclotron";
    user: string;
    /** The pane that sent it, where a user has more than one. */
    pane?: string;
    server: string;
    status: string;
    roomId?: string;
    membership?: string;
    members: { userId: string; membership: string }[];
    /** The client's own resolution of the membership, from its DAG. */
    resolved?: { userId: string; membership: string }[];
    dag?: { events: Pdu[]; state: [string, string, string][] };
    mls?: MlsExport;
    /** Hadron: the group of the user's own devices. */
    devices?: MlsExport;
}

export interface MlsExport {
    epoch: number;
    epochs: {
        current: string; siblings: string[]; past: string[]; tainted: string[]; refused: string[]; ruling?: [number, string];
        started?: { epoch: string; author: string; name: string; event_id?: string | null }[];
    };
    /** Whether the room is sequenced by the arbiter (vanilla MLS): one epoch at a time. */
    vanilla_mls?: boolean;
    leaves: { index: number; user: string; device: string }[];
    /** The trees of the forks held beside the current epoch. */
    forks?: { epoch: string; leaves: { index: number; user: string; device: string }[] }[];
}
