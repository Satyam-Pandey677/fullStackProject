import amqp from "amqplib"
import nodemailer from "nodemailer"

export const startSendMSGnConsumer = async() => {
    try {
        const connection = await amqp.connect({
            protocol:"amqp",
            hostname:process.env.RABBITMQ_HOST,
            port:5672,
            username:process.env.RABBITMQ_USERNAME,
            password:process.env.RABBITMQ_PASS
        })


        const channel = await connection.createChannel();

        const transporter = nodemailer.createTransport({
            host: "smtp.gmail.com",
            port: 465,
            secure: true,
            auth: {
                user: process.env.USER,
                pass: process.env.PASSWORD
            }
        });

        const consumeEmailQueue = async (queueName, label) => {
            await channel.assertQueue(queueName, { durable: true });

            channel.consume(queueName, async (msg) => {
                if (!msg) return;

                try {
                    const { to, subject, body } = JSON.parse(msg.content.toString());

                    await transporter.sendMail({
                        from: "BidIt",
                        to,
                        subject,
                        text: body
                    });

                    console.log(`${label} mail sent to ${to}`);
                    channel.ack(msg);
                } catch (error) {
                    console.log(`Failed to send ${label} message`, error.message);
                    // Discard malformed or permanently failing messages instead of blocking the queue
                    channel.nack(msg, false, false);
                }
            });
        };

        await consumeEmailQueue("send-otp", "OTP");
        console.log("✅ Mail service consumer started, listening for otp emails");

        await consumeEmailQueue("welcome-queue", "Notification");
    } catch (error) {
        console.log("Failed to start rabbitmq consumer", error)
    }
}