"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const client_1 = require("@prisma/client");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const app = (0, express_1.default)();
const prisma = new client_1.PrismaClient();
const PORT = process.env.PORT || 3000;
app.use((0, cors_1.default)());
app.use(express_1.default.json());
// Endpoint to check username availability
app.post('/api/users/check-username', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { username } = req.body;
        if (!username) {
            return res.status(400).json({ error: "Le nom d'utilisateur est requis." });
        }
        const lowerUsername = username.toLowerCase();
        const existingUser = yield prisma.user.findFirst({
            where: {
                username: lowerUsername,
            },
        });
        if (existingUser) {
            return res.status(409).json({ available: false, message: "Ce nom d'utilisateur est déjà pris." });
        }
        return res.status(200).json({ available: true, message: "Nom d'utilisateur disponible." });
    }
    catch (error) {
        console.error("Error checking username:", error);
        res.status(500).json({ error: "Erreur serveur lors de la vérification du nom d'utilisateur." });
    }
}));
// Endpoint to register username
app.post('/api/users/register', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { username } = req.body;
        if (!username || username.trim().length < 3) {
            return res.status(400).json({ error: "Le nom d'utilisateur doit contenir au moins 3 caractères." });
        }
        const lowerUsername = username.toLowerCase();
        const existingUser = yield prisma.user.findFirst({
            where: {
                username: lowerUsername,
            },
        });
        if (existingUser) {
            return res.status(409).json({ success: false, error: "Ce nom d'utilisateur est déjà pris." });
        }
        const newUser = yield prisma.user.create({
            data: {
                username: lowerUsername,
            },
        });
        return res.status(201).json({ success: true, user: newUser });
    }
    catch (error) {
        console.error("Error registering username:", error);
        res.status(500).json({ error: "Erreur serveur lors de la création du nom d'utilisateur." });
    }
}));
// ==========================================
// MESSAGING API ENDPOINTS
// ==========================================
// Search users by username (excluding the requester)
app.get('/api/users/search', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { q, exclude } = req.query;
        if (!q || typeof q !== 'string') {
            return res.status(400).json({ error: "Le paramètre de recherche 'q' est requis." });
        }
        const users = yield prisma.user.findMany({
            where: Object.assign({ username: {
                    contains: q.toLowerCase(),
                } }, (exclude && typeof exclude === 'string' ? { username: { not: exclude.toLowerCase() } } : {})),
            select: { id: true, username: true },
            take: 10,
        });
        res.json(users);
    }
    catch (error) {
        console.error("Error searching users:", error);
        res.status(500).json({ error: "Erreur serveur lors de la recherche d'utilisateurs." });
    }
}));
// Create or get an existing conversation between two users
app.post('/api/conversations', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { currentUsername, targetUsername } = req.body;
        if (!currentUsername || !targetUsername) {
            return res.status(400).json({ error: "currentUsername et targetUsername sont requis." });
        }
        if (currentUsername.toLowerCase() === targetUsername.toLowerCase()) {
            return res.status(400).json({ error: "Vous ne pouvez pas créer une conversation avec vous-même." });
        }
        // Find both users
        const users = yield prisma.user.findMany({
            where: {
                username: { in: [currentUsername.toLowerCase(), targetUsername.toLowerCase()] }
            }
        });
        if (users.length !== 2) {
            return res.status(404).json({ error: "L'un des utilisateurs (ou les deux) est introuvable." });
        }
        const currentUser = users.find(u => u.username === currentUsername.toLowerCase());
        const targetUser = users.find(u => u.username === targetUsername.toLowerCase());
        // Check if conversation already exists
        const existingConversation = yield prisma.conversation.findFirst({
            where: {
                AND: [
                    { participants: { some: { id: currentUser.id } } },
                    { participants: { some: { id: targetUser.id } } }
                ]
            },
            include: {
                participants: {
                    select: { id: true, username: true }
                }
            }
        });
        if (existingConversation) {
            return res.json(existingConversation);
        }
        // Create new conversation
        const newConversation = yield prisma.conversation.create({
            data: {
                participants: {
                    connect: [{ id: currentUser.id }, { id: targetUser.id }]
                }
            },
            include: {
                participants: {
                    select: { id: true, username: true }
                }
            }
        });
        res.status(201).json(newConversation);
    }
    catch (error) {
        console.error("Error creating conversation:", error);
        res.status(500).json({ error: "Erreur serveur lors de la création de la conversation." });
    }
}));
// Get all conversations for a specific user
app.get('/api/conversations/:username', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { username } = req.params;
        const userConversations = yield prisma.conversation.findMany({
            where: {
                participants: {
                    some: { username: username.toLowerCase() }
                }
            },
            include: {
                participants: {
                    select: { id: true, username: true }
                },
                messages: {
                    orderBy: { createdAt: 'desc' },
                    take: 1, // Get only the latest message for the preview
                }
            },
            orderBy: {
                updatedAt: 'desc'
            }
        });
        // Format response to be easier to consume on frontend
        const formattedConversations = userConversations.map(conv => {
            const otherParticipant = conv.participants.find(p => p.username !== username.toLowerCase());
            return {
                id: conv.id,
                updatedAt: conv.updatedAt,
                otherParticipant,
                lastMessage: conv.messages[0] || null
            };
        });
        res.json(formattedConversations);
    }
    catch (error) {
        console.error("Error fetching conversations:", error);
        res.status(500).json({ error: "Erreur serveur lors de la récupération des conversations." });
    }
}));
// Get messages for a specific conversation
app.get('/api/messages/:conversationId', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { conversationId } = req.params;
        const messages = yield prisma.message.findMany({
            where: { conversationId },
            include: {
                sender: { select: { username: true } }
            },
            orderBy: { createdAt: 'asc' }
        });
        res.json(messages);
    }
    catch (error) {
        console.error("Error fetching messages:", error);
        res.status(500).json({ error: "Erreur serveur lors de la récupération des messages." });
    }
}));
// Send a new message
app.post('/api/messages', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { conversationId, senderUsername, content } = req.body;
        if (!conversationId || !senderUsername || !content) {
            return res.status(400).json({ error: "conversationId, senderUsername, et content sont requis." });
        }
        const sender = yield prisma.user.findUnique({
            where: { username: senderUsername.toLowerCase() }
        });
        if (!sender) {
            return res.status(404).json({ error: "Expéditeur introuvable." });
        }
        // Verify that the conversation exists and the user is a participant
        const conversation = yield prisma.conversation.findFirst({
            where: {
                id: conversationId,
                participants: { some: { id: sender.id } }
            }
        });
        if (!conversation) {
            return res.status(403).json({ error: "Conversation introuvable ou vous n'y avez pas accès." });
        }
        // Create the message and update the conversation's updatedAt timestamp
        const [newMessage] = yield prisma.$transaction([
            prisma.message.create({
                data: {
                    content,
                    senderId: sender.id,
                    conversationId
                },
                include: {
                    sender: { select: { username: true } }
                }
            }),
            prisma.conversation.update({
                where: { id: conversationId },
                data: { updatedAt: new Date() }
            })
        ]);
        res.status(201).json(newMessage);
    }
    catch (error) {
        console.error("Error sending message:", error);
        res.status(500).json({ error: "Erreur serveur lors de l'envoi du message." });
    }
}));
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
