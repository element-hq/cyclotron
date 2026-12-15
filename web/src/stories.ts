import type { Arch } from "./types";

/** The story of a room in each world, in a few paragraphs. */
export const STORIES: Record<Arch, { title: string; tagline: string; paragraphs: string[] }> = {
    photon: {
        title: "Photon",
        tagline: "Serverless rooms over encrypted to-device messages.",
        paragraphs: [
            "Alice creates the room on her own device: she writes an m.room.create event, then her own m.room.member join, and signs nothing to any server. The room id is minted from the create event. No homeserver ever stores a room DAG; each of synapse1..3 is reduced to its identity services: login, device lists and cross-signing keys (/keys/*), one-time keys, and relaying opaque to-device messages.",
            "Participants are ordinary Matrix users (@alice:synapse1, @bob:synapse2) and membership is decided by m.room.member events under the room version 12 rules, exactly as in a normal room. Which devices receive the room's traffic is derived from the Matrix device lists: every device of a joined or invited user that is cross-signed by its owner.",
            "Each client keeps the whole DAG (events carry prev_events and prev_state_events), authorises every event against the state before it, and resolves forks with the v12 state resolution. An invite is an m.room.member event Alice fans out as a Megolm-encrypted to-device message to every eligible device of every member, including the invitee; Bob's client accepts by authoring his join and fanning it out the same way. A kick is the same with membership leave, and the kicked device simply stops being a recipient.",
            "Missing parents are repaired peer to peer: a client that receives an event whose prev_events it lacks asks the sender (over to-device) for the gap, and every minute each client announces its DAG heads so stragglers catch up.",
        ],
    },
    boson: {
        title: "Boson",
        tagline: "Serverless rooms carried by a decentralised MLS group, with the creator's homeserver as arbiter.",
        paragraphs: [
            "Alice creates the room on her own device: she writes an m.room.create event, then her own m.room.member join, and signs nothing to any server. The room id is minted from the create event. No homeserver stores a room DAG; each of synapse1..3 provides only identity services (login, device lists, cross-signing keys, one-time keys) and relays opaque to-device messages. Each client keeps the whole DAG, authorises every event against the state before it, and resolves forks with the room version 12 rules.",
            "Participants are ordinary Matrix users (@alice:synapse1, @bob:synapse2) and membership is decided by m.room.member events exactly as in a normal room. What carries the room's traffic is an MLS group (OpenMLS, decentralised MLS fork): every event is an MLS application message under the group's current epoch, sent as the same to-device message to every device in the group, and the group's roster is reconciled against the room's membership rather than taken from proposals. Each cross-signed device of a member is a leaf in the ratchet tree, identified by the KeyPackage it uploads to its homeserver as a one-time key of algorithm fermion.v1.key_package.",
            "When Alice invites Bob, her device fans out the m.room.member invite together with the room's state; as the room's committer it then claims a KeyPackage for each of Bob's devices, commits an Add to the group (a DAG event carrying the commit) and sends each device an Olm-encrypted Welcome that also carries the commit. Bob's client accepts by authoring his join and sending it through the group.",
            "Commits may fork when two devices commit at once, so epochs form a DAG too. Synapse1, Alice's homeserver, is the arbiter: each committer reports its commit (client API /fermion.v1/rooms/{id}/commits, forwarded over federation to synapse1), and synapse1 rules which commit is built on the head. The server never joins the group, never sees a commit's contents, and holds no room state; it only sequences. Members that hold a losing branch rejoin the winning one via a re-Welcome.",
            "A kick is an m.room.member leave; on the next commit the kicked member's leaves are removed from the tree, so the epoch secret moves on and its devices cannot read what follows. Missing events are repaired peer to peer: a client asks the sender for a gap, and every minute each client announces its DAG heads so stragglers catch up.",
        ],
    },
    hadron: {
        title: "Hadron",
        tagline: "Serverless rooms carried by decentralised MLS with one leaf per user and no arbiter.",
        paragraphs: [
            "As in boson, Alice creates the room on her own device and no homeserver stores a room DAG: synapse1..3 provide identity services, relay opaque to-device messages and keep each user's account data. Each client keeps the whole DAG, authorises every event and resolves forks itself. Membership is decided by m.room.member events; the room's state is the authority on who is in the group, and the group's tree is a copy of it.",
            "The room's group has one leaf per user, not per device (the leaf is named for the user with device *). All of a user's devices hold that leaf's keys. They share them through the user's device group: a room of the user's own with nobody else in it, whose group has one leaf per device. The MLS trees view shows both: the user's devices on top, then the room as this user holds it. Both are decentralised MLS, so either can fork; a fork's tree is drawn beside the current one until it is resolved.",
            "When Alice invites Bob she claims one of Bob's KeyPackages (published for device *, usable by any of his devices), commits an Add and sends a Welcome. If she does not, Bob adds himself with an external commit, and failing that another member adds the leaf the room's state calls for. A kick removes the user's leaf on the next commit.",
            "There is no arbiter. When two members commit at once the epochs fork, every member picks the same branch by rule (the lowest epoch id) and the winner's side redoes what the loser's commit did. The creator's homeserver sequences commits only for a room created with the vanilla MLS box ticked.",
            "Each device saves its rooms, encrypted, to account data (the save account data hops), so a new device of the user takes up the rooms with nobody else online. It joins the device group by an external commit vouched for by a sibling device, or by recovery; the first login here sets recovery up under the passphrase cyclotron, which is also what gives the user's leaf its succession key.",
        ],
    },
    lepton: {
        title: "Lepton",
        tagline: "Client-side state resolution for ordinary server-side rooms, with attested state.",
        paragraphs: [
            "Alice creates the room on synapse1 with /createRoom in room version org.matrix.msc4242.12. The room is an ordinary Matrix room: the server builds and signs every PDU, orders the timeline, persists history and federates it to synapse2 and synapse3 when Bob and Charlie join. What changes is that the clients stop taking their server's word for the room's state.",
            "Participants are Matrix users on their own homeservers. Each client asks its server for events in federation format (an org.matrix.lepton sliding-sync extension) and keeps the room's state DAG itself: it authorises each state event against the state before it and resolves with the v12 rules, treating its own resolution as the truth about who is a member and what the power levels are. Megolm keys go only to members the client itself resolved.",
            "Because the server signs PDUs on the client's behalf, a DAG alone cannot stop a server from forging state in a member's name. So every state event a client sends (an invite, a join, a kick) carries an attestation: a MAC keyed from the sender's Megolm session, which room members can verify and the server cannot produce. Members who joined later cannot verify old attestations, so members vouch for state they verified with seals.",
            "The sequence diagram looks like classic Matrix: client to server sends, server to server federation transactions, sync responses, with the extra attestation content inside state events and the client's own resolver deciding what the member list shows. In this playground all three users sit on synapse1, because Synapse's MSC4242 branch does not yet federate state-DAG rooms (its /invite and /send_join refuse them), so synapse2 and synapse3 idle.",
        ],
    },
};
