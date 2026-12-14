
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason
} = require("@whiskeysockets/baileys");

const pino = require("pino");
const fs = require("fs");
const path = require("path");
const http = require("http");

const PORT = process.env.PORT || 10000;
const PHONE_NUMBER = (process.env.PHONE_NUMBER || "").replace(/\D/g, "");
const OWNER_JID = process.env.OWNER_JID || "";

const DATA_DIR = process.env.DATA_DIR || "./data";
const AUTH_DIR = path.join(DATA_DIR, "auth_info");

fs.mkdirSync(AUTH_DIR, { recursive: true });

function loadJSON(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function saveJSON(file, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

const settingsFile = path.join(DATA_DIR, "settings.json");
const warningsFile = path.join(DATA_DIR, "warnings.json");

const settings = loadJSON(settingsFile);
const warnings = loadJSON(warningsFile);

const PREFIX = ".";

let reconnecting = false;
let pairingRequested = false;

// RENDER HEALTH CHECK
http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("SADI_8K GROUP BAN BOT IS RUNNING!");
}).listen(PORT, "0.0.0.0", () => {
  console.log("SADI_8K SERVER STARTED:", PORT);
});

function getText(message) {
  const m =
    message?.ephemeralMessage?.message ||
    message?.viewOnceMessage?.message ||
    message;

  return (
    m?.conversation ||
    m?.extendedTextMessage?.text ||
    m?.imageMessage?.caption ||
    m?.videoMessage?.caption ||
    ""
  );
}

async function startBot() {
  const { state, saveCreds } =
    await useMultiFileAuthState(AUTH_DIR);

  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: "silent" }),
    printQRInTerminal: false,
    browser: ["SADI_8K BOT", "Chrome", "1.0.0"],
    syncFullHistory: false
  });

  sock.ev.on("creds.update", saveCreds);

  // WHATSAPP PAIRING CODE
  if (!state.creds.registered && !pairingRequested) {
    if (!PHONE_NUMBER) {
      console.log("ERROR: Set PHONE_NUMBER in Render Environment.");
    } else {
      pairingRequested = true;
      try {
        const code = await sock.requestPairingCode(PHONE_NUMBER);
        console.log("SADI_8K PAIRING CODE:", code);
      } catch (err) {
        pairingRequested = false;
        console.error("PAIRING ERROR:", err.message);
      }
    }
  }

  // CONNECTION & RECONNECT
  sock.ev.on("connection.update", ({ connection, lastDisconnect }) => {
    if (connection === "open") {
      console.log("SADI_8K BOT CONNECTED SUCCESSFULLY!");
      reconnecting = false;
      pairingRequested = false;
    }

    if (connection === "close" && !reconnecting) {
      const status =
        lastDisconnect?.error?.output?.statusCode;

      if (status === DisconnectReason.loggedOut) {
        console.log("WhatsApp logged out. New pairing required.");
        return;
      }

      reconnecting = true;
      console.log("Connection lost. Reconnecting...");

      setTimeout(() => {
        reconnecting = false;
        startBot().catch(console.error);
      }, 5000);
    }
  });

  // WELCOME & GOODBYE
  sock.ev.on("group-participants.update", async (event) => {
    const id = event.id;
    const s = settings[id] || {};

    for (const user of event.participants) {
      try {
        if (event.action === "add" && s.welcome !== false) {
          await sock.sendMessage(id, {
            text:
              `🎀 Welcome to our group!\n\n` +
              `❤️ Welcome @${user.split("@")[0]}\n` +
              `🤖 আমি SADI_8K BOT বলছি।\n` +
              `👑 Owner: SADI_8K\nEnjoy your stay!`,
            mentions: [user]
          });
        }

        if (event.action === "remove" && s.goodbye !== false) {
          await sock.sendMessage(id, {
            text: `💔 Goodbye @${user.split("@")[0]}!\n🤖 SADI_8K BOT`,
            mentions: [user]
          });
        }
      } catch (err) {
        console.log("WELCOME ERROR:", err.message);
      }
    }
  });

  // MESSAGE SYSTEM
  sock.ev.on("messages.upsert", async ({ messages }) => {
    const msg = messages[0];

    if (!msg?.message || msg.key.fromMe) return;

    const id = msg.key.remoteJid;
    if (!id?.endsWith("@g.us")) return;

    const sender = msg.key.participant;
    if (!sender) return;

    const body = getText(msg.message).trim();
    const parts = body.split(/\s+/);
    const command = parts[0]?.toLowerCase();
    const args = parts.slice(1);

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

    const ownerNumber = OWNER_JID.split("@")[0];
    const isOwner =
      OWNER_JID &&
      (sender === OWNER_JID ||
       sender.split("@")[0] === ownerNumber);

    if (!settings[id]) settings[id] = {};
    const s = settings[id];

    const key = `${id}:${sender}`;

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
.warn @user
.warnings
.resetwarn @user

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
      }, { quoted: msg });
    }

    if (command === ".alive") {
      return sock.sendMessage(id, {
        text: "💗 SADI_8K BOT IS ALIVE!"
      });
    }

    if (command === ".ping") {
      return sock.sendMessage(id, { text: "PONG! 🏓" });
    }

    if (command === ".owner") {
      return sock.sendMessage(id, {
        text: OWNER_JID
          ? `👑 OWNER: @${ownerNumber}`
          : "👑 OWNER: SADI_8K",
        mentions: OWNER_JID ? [OWNER_JID] : []
      });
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

      const value = args[0]?.toLowerCase();

      if (!["on", "off"].includes(value)) {
        return sock.sendMessage(id, {
          text: `Use ${command} on or ${command} off`
        });
      }

      const setting = command.slice(1);
      s[setting] = value === "on";
      saveJSON(settingsFile, settings);

      return sock.sendMessage(id, {
        text: `✅ ${setting} is now ${value.toUpperCase()}`
      });
    }

    // MANUAL WARNING
    if (command === ".warn") {
      if (!isAdmin && !isOwner) {
        return sock.sendMessage(id, {
          text: "❌ Only admins can warn members."
        });
      }

      const target = msg.message.extendedTextMessage
        ?.contextInfo?.mentionedJid?.[0];

      if (!target) {
        return sock.sendMessage(id, {
          text: "Use .warn @user"
        });
      }

      const wk = `${id}:${target}`;
      warnings[wk] = (warnings[wk] || 0) + 1;
      saveJSON(warningsFile, warnings);

      return sock.sendMessage(id, {
        text: `⚠️ Warning ${warnings[wk]} for @${target.split("@")[0]}`,
        mentions: [target]
      });
    }

    // SHOW WARNINGS
    if (command === ".warnings") {
      const list = Object.entries(warnings)
        .filter(([k, v]) => k.startsWith(id + ":") && v > 0);

      const text = list.length
        ? list.map(([k, v]) =>
            `@${k.split(":").slice(1).join(":").split("@")[0]}: ${v}`
          ).join("\n")
        : "No warnings found.";

      return sock.sendMessage(id, {
        text: `⚠️ GROUP WARNINGS\n${text}`,
        mentions: list.map(([k]) => k.split(":").slice(1).join(":"))
      });
    }

    // RESET WARNING
    if (command === ".resetwarn") {
      if (!isAdmin && !isOwner) {
        return sock.sendMessage(id, {
          text: "❌ Only admins can reset warnings."
        });
      }

      const target = msg.message.extendedTextMessage
        ?.contextInfo?.mentionedJid?.[0];

      if (!target) {
        return sock.sendMessage(id, {
          text: "Use .resetwarn @user"
        });
      }

      delete warnings[`${id}:${target}`];
      saveJSON(warningsFile, warnings);

      return sock.sendMessage(id, {
        text: "✅ Warnings reset successfully."
      });
    }

    // ANTILINK & ANTISTICKER
    const m =
      msg.message.ephemeralMessage?.message ||
      msg.message.viewOnceMessage?.message ||
      msg.message;

    const isSticker = !!m.stickerMessage;
    const isLink =
      /(https?:\/\/|www\.|chat\.whatsapp\.com\/)/i.test(body);

    const violation =
      (s.antilink && isLink) ||
      (s.antisticker && isSticker);

    if (violation && !isAdmin && !isOwner) {
      try {
        await sock.sendMessage(id, { delete: msg.key });
      } catch (err) {
        console.log("DELETE ERROR:", err.message);
      }

      warnings[key] = (warnings[key] || 0) + 1;
      saveJSON(warningsFile, warnings);

      if (warnings[key] >= 2) {
        try {
          await sock.groupParticipantsUpdate(
            id, [sender], "remove"
          );

          delete warnings[key];
          saveJSON(warningsFile, warnings);

          return sock.sendMessage(id, {
            text: `🚫 @${sender.split("@")[0]} removed after repeated violations.`,
            mentions: [sender]
          });
        } catch {
          return sock.sendMessage(id, {
            text: "⚠️ I need group admin permission to remove this member."
          });
        }
      }

      return sock.sendMessage(id, {
        text:
          `⚠️ WARNING 1/2\n` +
          `Please do not send unauthorized links or stickers.\n` +
          `🤖 SADI_8K BOT`,
        mentions: [sender]
      });
    }

    // GROUP RULES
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

startBot().catch(err => {
  console.error("BOT START ERROR:", err);
  process.exit(1);
});
