import express from 'express';
import cors from 'cors';
import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Endpoint to check username availability
app.post('/api/users/check-username', async (req, res) => {
    try {
        const { username } = req.body;

        if (!username) {
            return res.status(400).json({ error: "Le nom d'utilisateur est requis." });
        }

        const lowerUsername = username.toLowerCase();

        const existingUser = await prisma.user.findFirst({
            where: {
                username: lowerUsername,
            },
        });

        if (existingUser) {
            return res.status(409).json({ available: false, message: "Ce nom d'utilisateur est déjà pris." });
        }

        return res.status(200).json({ available: true, message: "Nom d'utilisateur disponible." });
    } catch (error) {
        console.error("Error checking username:", error);
        res.status(500).json({ error: "Erreur serveur lors de la vérification du nom d'utilisateur." });
    }
});

// Endpoint to register username
app.post('/api/users/register', async (req, res) => {
    try {
        const { username } = req.body;

        if (!username || username.trim().length < 3) {
            return res.status(400).json({ error: "Le nom d'utilisateur doit contenir au moins 3 caractères." });
        }

        const lowerUsername = username.toLowerCase();

        const existingUser = await prisma.user.findFirst({
            where: {
                username: lowerUsername,
            },
        });

        if (existingUser) {
            return res.status(409).json({ success: false, error: "Ce nom d'utilisateur est déjà pris." });
        }

        const newUser = await prisma.user.create({
            data: {
                username: lowerUsername,
            },
        });

        return res.status(201).json({ success: true, user: newUser });
    } catch (error) {
        console.error("Error registering username:", error);
        res.status(500).json({ error: "Erreur serveur lors de la création du nom d'utilisateur." });
    }
});

// ==========================================
// MESSAGING API ENDPOINTS
// ==========================================

// Search users by username (excluding the requester)
app.get('/api/users/search', async (req, res) => {
    try {
        const { q, exclude } = req.query;
        if (!q || typeof q !== 'string') {
            return res.status(400).json({ error: "Le paramètre de recherche 'q' est requis." });
        }

        const users = await prisma.user.findMany({
            where: {
                username: {
                    contains: q.toLowerCase(),
                },
                ...(exclude && typeof exclude === 'string' ? { username: { not: exclude.toLowerCase() } } : {}),
            },
            select: { id: true, username: true },
            take: 10,
        });

        res.json(users);
    } catch (error) {
        console.error("Error searching users:", error);
        res.status(500).json({ error: "Erreur serveur lors de la recherche d'utilisateurs." });
    }
});

// Create or get an existing conversation between two users
app.post('/api/conversations', async (req, res) => {
    try {
        const { currentUsername, targetUsername } = req.body;

        if (!currentUsername || !targetUsername) {
            return res.status(400).json({ error: "currentUsername et targetUsername sont requis." });
        }

        if (currentUsername.toLowerCase() === targetUsername.toLowerCase()) {
            return res.status(400).json({ error: "Vous ne pouvez pas créer une conversation avec vous-même." });
        }

        // Find both users
        const users = await prisma.user.findMany({
            where: {
                username: { in: [currentUsername.toLowerCase(), targetUsername.toLowerCase()] }
            }
        });

        if (users.length !== 2) {
            return res.status(404).json({ error: "L'un des utilisateurs (ou les deux) est introuvable." });
        }

        const currentUser = users.find(u => u.username === currentUsername.toLowerCase())!;
        const targetUser = users.find(u => u.username === targetUsername.toLowerCase())!;

        // Check if conversation already exists
        const existingConversation = await prisma.conversation.findFirst({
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
        const newConversation = await prisma.conversation.create({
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
    } catch (error) {
        console.error("Error creating conversation:", error);
        res.status(500).json({ error: "Erreur serveur lors de la création de la conversation." });
    }
});

// Get all conversations for a specific user
app.get('/api/conversations/:username', async (req, res) => {
    try {
        const { username } = req.params;

        const userConversations = await prisma.conversation.findMany({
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
    } catch (error) {
        console.error("Error fetching conversations:", error);
        res.status(500).json({ error: "Erreur serveur lors de la récupération des conversations." });
    }
});

// Get messages for a specific conversation
app.get('/api/messages/:conversationId', async (req, res) => {
    try {
        const { conversationId } = req.params;

        const messages = await prisma.message.findMany({
            where: { conversationId },
            include: {
                sender: { select: { username: true } }
            },
            orderBy: { createdAt: 'asc' }
        });

        res.json(messages);
    } catch (error) {
        console.error("Error fetching messages:", error);
        res.status(500).json({ error: "Erreur serveur lors de la récupération des messages." });
    }
});

// Send a new message
app.post('/api/messages', async (req, res) => {
    try {
        const { conversationId, senderUsername, content } = req.body;

        if (!conversationId || !senderUsername || !content) {
            return res.status(400).json({ error: "conversationId, senderUsername, et content sont requis." });
        }

        const sender = await prisma.user.findUnique({
            where: { username: senderUsername.toLowerCase() }
        });

        if (!sender) {
            return res.status(404).json({ error: "Expéditeur introuvable." });
        }

        // Verify that the conversation exists and the user is a participant
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: conversationId,
                participants: { some: { id: sender.id } }
            }
        });

        if (!conversation) {
            return res.status(403).json({ error: "Conversation introuvable ou vous n'y avez pas accès." });
        }

        // Create the message and update the conversation's updatedAt timestamp
        const [newMessage] = await prisma.$transaction([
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
    } catch (error) {
        console.error("Error sending message:", error);
        res.status(500).json({ error: "Erreur serveur lors de l'envoi du message." });
    }
});

app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server is running on http://0.0.0.0:${PORT}`);
});
