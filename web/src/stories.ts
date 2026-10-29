import type { Arch } from "./types";

/** The story of a room in each world, in a few paragraphs. */
export const STORIES: Record<Arch, { title: string; tagline: string; paragraphs: string[] }> = {
    photon: {
        title: "Photon",
        tagline: "Serverless rooms over encrypted to-device messages.",
        paragraphs: [
            "Alice creates the room on her own device: she writes an m.room.create event, then her own m.room.member join, and signs nothing to any server. The room id is minted from the create event. No homeserver ever stores a room DAG; each of synapse1..3 is reduced to its identity services: login, device lists and cross-signing keys (/keys/*), one-time keys, and relaying opaque to-device messages.",
            "Participants are ordinary Matrix users (@alice:synapse1, @bob:synapse2) and membership is decided by m.room.member events under the room version 12 rules, exactly as in a normal room. Which devices receive the room's traffic is derived from the Matrix device lists: every device of a joined or invited user that is cross-signed by its owner (this playground relaxes that to every device, since each login here is a fresh, unsigned device).",
            "Each client keeps the whole DAG (events carry prev_events and prev_state_events), authorises every event against the state before it, and resolves forks with the v12 state resolution. An invite is an m.room.member event Alice fans out as a Megolm-encrypted to-device message to every eligible device of every member, including the invitee; Bob's client accepts by authoring his join and fanning it out the same way. A kick is the same with membership leave, and the kicked device simply stops being a recipient.",
            "Missing parents are repaired peer to peer: a client that receives an event whose prev_events it lacks asks the sender (over to-device) for the gap, and every minute each client announces its DAG heads so stragglers catch up.",
        ],
    },
    boson: {
        title: "Boson",
        tagline: "Photon rooms encrypted with decentralised MLS, arbitrated by the creator's homeserver.",
        paragraphs: [
            "The room is a photon room: Alice's device authors the create event and the clients hold the DAG. But the transport is an MLS group (OpenMLS, decentralised MLS fork) rather than Megolm: every message is an MLS application message under the group's current epoch, and the group's roster is reconciled against the room's membership rather than taken from proposals.",
            "Participants are still Matrix users, but inside the group each device is a leaf in the MLS ratchet tree, identified by its KeyPackage (uploaded to its homeserver as a one-time key of algorithm fermion.v1.key_package). When Alice invites Bob she fans out the m.room.member invite as before; her device, as the room's committer, then claims a KeyPackage for each of Bob's devices, commits an Add to the group (a DAG event carrying the commit) and sends Bob an Olm-encrypted Welcome that also carries the commit PDU.",
            "Commits may fork when two devices commit at once, so epochs form a DAG too. Synapse1, Alice's homeserver, is the arbiter: each committer reports its commit (client API /fermion.v1/rooms/{id}/commits, forwarded over federation to synapse1), and synapse1 rules which commit is built on the head. The server never joins the group, never sees a commit's contents, and holds no room state; it only sequences. Members that hold a losing branch rejoin the winning one via a re-Welcome.",
            "A kick removes the member from the room and, on the next commit, removes its leaves from the tree, so the epoch secret moves on and the kicked device cannot read what follows.",
        ],
    },
    lepton: {
        title: "Lepton",
        tagline: "Client-side state resolution for ordinary server-side rooms, with attested state.",
        paragraphs: [
            "Alice creates the room on synapse1 with /createRoom in room version org.matrix.msc4242.12. The room is an ordinary Matrix room: the server builds and signs every PDU, orders the timeline, persists history and federates it to synapse2 and synapse3 when Bob and Charlie join. What changes is that the clients stop taking their server's word for the room's state.",
            "Participants are Matrix users on their own homeservers. Each client asks its server for events in federation format (an org.matrix.lepton sliding-sync extension) and keeps the room's state DAG itself: it authorises each state event against the state before it and resolves with the v12 rules, treating its own resolution as the truth about who is a member and what the power levels are. Megolm keys go only to members the client itself resolved.",
            "Because the server signs PDUs on the client's behalf, a DAG alone cannot stop a server from forging state in a member's name. So every state event a client sends (an invite, a join, a kick) carries an attestation: a MAC keyed from the sender's Megolm session, which room members can verify and the server cannot produce. Members who joined later cannot verify old attestations, so members vouch for state they verified with seals.",
            "In this playground all three users sit on synapse1: Synapse's MSC4242 branch does not yet federate state-DAG rooms (its /invite and /send_join refuse them), so synapse2 and synapse3 idle. Over federation the servers would exchange the same PDUs they hand to their clients.",
            "The sequence diagram therefore looks like classic Matrix: client to server sends, server to server federation transactions, sync responses, with the extra attestation content inside state events and the client's own resolver deciding what the member list shows.",
        ],
    },
};
