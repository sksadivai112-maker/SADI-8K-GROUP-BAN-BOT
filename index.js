
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");

const pino = require("pino");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const ask = (q) => new Promise(resolve =>
  rl.question(q, resolve)
);

const settings = {};
const warnings = {};

const PREFIX = ".";

async function startBot() {
  const { state, saveCreds } =
    await useMultiFileAuthState("./auth_info");

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false
  });

  sock.ev.on("creds.update", saveCreds);

  if (!state.creds.registered) {
    const phone = (await ask(
      "WhatsApp number with country code: "
    )).replace(/\D/g, "");

    const code = await sock.requestPairingCode(phone);
    console.log("SADI_8K PAIRING CODE:", code);
    rl.close();
  }

  sock.ev.on("connection.update", ({ connection }) => {
    if (connection === "open") {
      console.log("SADI_8K BOT CONNECTED!");
    }
  });

  // WELCOME & GOODBYE
  sock.ev.on("group-participants.update", async (event) => {
    const id = event.id;
    const s = settings[id] || {};

    for (const user of event.participants) {
      if (event.action === "add" && s.welcome !== false) {
        await sock.sendMessage(id, {
          text:
            `🎀 Welcome to our group!\n\n` +
            `❤️ Welcome @${user.split("@")[0]}\n` +
            `🤖 আমি SADI_8K BOT বলছি।\n` +
            `👑 Owner: SADI_8K\n` +
            `Enjoy your stay!`,
          mentions: [user]
        });
      }

      if (event.action === "remove" && s.goodbye !== false) {
        await sock.sendMessage(id, {
          text: `💔 Goodbye @${user.split("@")[0]}!\n` +
                `🤖 SADI_8K BOT`,
          mentions: [user]
        });
      }
    }
  });

  // MESSAGE SYSTEM
  sock.ev.on("messages.upsert", async ({ messages }) => {
    const msg = messages[0];
    if (!msg || !msg.message || msg.key.fromMe) return;

    const id = msg.key.remoteJid;
    if (!id || !id.endsWith("@g.us")) return;

    const sender = msg.key.participant;
    const body =
      msg.message.conversation ||
      msg.message.extendedTextMessage?.text ||
      "";

    const command = body.trim().split(/\s+/)[0].toLowerCase();
    const args = body.trim().split(/\s+/).slice(1);

    let metadata;
    try {
      metadata = await sock.groupMetadata(id);
    } catch {
      return;
    }

    const admins = metadata.participants
      .filter(p => p.admin)
      .map(p => p.id);

    const isAdmin = admins.includes(sender);
    const isOwner = sender === process.env.OWNER_JID;

    if (!settings[id]) settings[id] = {};
    const s = settings[id];

    // MENU
    if (command === ".menu") {
      return sock.sendMessage(id, {
        text:
`💗 SADI_8K BOT MENU 💗

👑 OWNER: SADI_8K

♡ GROUP COMMANDS ♡
.menu
.groupinfo
.rules
.welcome on/off
.goodbye on/off
.antilink on/off
.antisticker on/off
.warn
.warnings
.resetwarn

♡ BOT INFO ♡
.alive
.ping
.owner

POWERED BY SADI_8K`
      }, { quoted: msg });
    }

    // GROUP INFO
    if (command === ".groupinfo") {
      return sock.sendMessage(id, {
        text:
          `👥 GROUP: ${metadata.subject}\n` +
          `👤 MEMBERS: ${metadata.participants.length}\n` +
          `🤖 BOT: SADI_8K`
      });
    }

    if (command === ".alive") {
      return sock.sendMessage(id, {
        text: "💗 SADI_8K BOT IS ALIVE!"
      });
    }

    if (command === ".ping") {
      return sock.sendMessage(id, { text: "PONG! 🏓" });
    }

    // ADMIN SETTINGS
    if ([
      ".welcome", ".goodbye",
      ".antilink", ".antisticker"
    ].includes(command)) {
      if (!isAdmin && !isOwner) {
        return sock.sendMessage(id, {
          text: "❌ Only group admins can use this."
        });
      }

      const key = command.slice(1);
      const value = args[0]?.toLowerCase();

      if (!["on", "off"].includes(value)) {
        return sock.sendMessage(id, {
          text: `Use ${command} on or ${command} off`
        });
      }

      s[key] = value === "on";

      return sock.sendMessage(id, {
        text: `✅ ${key} is now ${value.toUpperCase()}`
      });
    }

    // ANTILINK & ANTISTICKER
    const isSticker = !!msg.message.stickerMessage;
    const isLink = /(https?:\/\/|chat\.whatsapp\.com\/)/i.test(body);

    const violation =
      (s.antilink && isLink) ||
      (s.antisticker && isSticker);

    if (violation && !isAdmin && !isOwner) {
      try {
        await sock.sendMessage(id, {
          delete: msg.key
        });
      } catch {}

      const key = `${id}:${sender}`;
      warnings[key] = (warnings[key] || 0) + 1;

      if (warnings[key] >= 2) {
        try {
          await sock.groupParticipantsUpdate(
            id, [sender], "remove"
          );
          delete warnings[key];

          return sock.sendMessage(id, {
            text: `🚫 @${sender.split("@")[0]} removed after repeated violations.`,
            mentions: [sender]
          });
        } catch {
          return sock.sendMessage(id, {
            text: "⚠️ Warning limit reached, but I need group admin permission to remove this member."
          });
        }
      }

      return sock.sendMessage(id, {
        text:
          `⚠️ WARNING 1/2\n` +
          `Please do not send group links or stickers.\n` +
          `SADI_8K BOT`,
        mentions: [sender]
      });
    }

    // RULES
    if (command === ".rules") {
      return sock.sendMessage(id, {
        text:
          "📌 GROUP RULES\n" +
          "1. Respect everyone.\n" +
          "2. No spam.\n" +
          "3. No unauthorized links.\n" +
          "4. No sticker spam.\n" +
          "5. Follow admin instructions."
      });
    }
  });
}

startBot().catch(console.error);
