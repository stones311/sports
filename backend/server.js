require("dotenv").config();
const express = require("express");
const axios = require("axios");
const { messagingApi } = require("@line/bot-sdk");
const {
  generateSportChoiceMessage,
  generateDatePickerMessage,
  generateTimePickerMessage,
  generateLocationRequestMessage,
  generateNearbyLocationsFlex,
  generateHostChoiceMessage,
  generateTotalCapacityMessage,
  generateCurrentCountMessage,
  generateCreateEventFlex,
  generateSearchSportMessage,
  generateSearchLocationRequestMessage,
  generateNearbyVenuesFlex,
} = require("./linebot");

const app = express();
const PORT = process.env.PORT || 3000;

const config = {
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  channelSecret: process.env.LINE_CHANNEL_SECRET,
};

const client = new messagingApi.MessagingApiClient({
  channelAccessToken: config.channelAccessToken,
});

app.use(express.json());

const userSessions = {};

app.get("/", function (req, res) {
  res.send("SportSync Backend is running!");
});

app.get("/webhook", function (req, res) {
  res.status(200).send("Webhook Verified Successfully!");
});

app.post("/webhook", async function (req, res) {
  const events = req.body.events;

  if (events && events.length > 0) {
    for (const event of events) {
      const userId = event.source.userId;

      if (event.type === "message" && event.message.type === "text") {
        const userText = event.message.text;

        if (userText === "我要揪團") {
          userSessions[userId] = { step: "select_sport" };
          const msg = generateSportChoiceMessage();
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [msg],
          });
        } else if (userText === "找場地" || userText === "附近場地") {
          userSessions[userId] = { step: "search_select_sport" };
          const msg = generateSearchSportMessage();
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [msg],
          });
        } else if (userText.startsWith("找場地 運動:")) {
          const sport = userText.split("運動:")[1];
          userSessions[userId] = { step: "search_get_location", sport };
          const msg = generateSearchLocationRequestMessage(sport);
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [msg],
          });
        } else if (userText.startsWith("我要揪團 運動:")) {
          const sport = userText.split("運動:")[1];
          userSessions[userId] = { step: "select_date", sport };
          const msg = generateDatePickerMessage(sport);
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [msg],
          });
        } else if (userText.startsWith("選擇場地 ")) {
          const locationName = userText.replace("選擇場地 ", "");
          const session = userSessions[userId];
          if (session) {
            session.locationName = locationName;
            session.step = "select_host_region";

            const msg = generateHostChoiceMessage(locationName);
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [msg],
            });
          }
        }
        // 接收地區身分，直接進入「選擇 1~13 總人數」
        else if (userText.startsWith("設定地區 ")) {
          const session = userSessions[userId];
          if (session && session.step === "select_host_region") {
            session.regionLabel = userText.replace("設定地區 ", "");
            session.step = "select_total_capacity";

            const msg = generateTotalCapacityMessage();
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [msg],
            });
          }
        }
        // 接收選擇好的總人數（1 ~ 13 人），直接進入「選擇目前已有幾人」
        else if (userText.startsWith("總人數 ")) {
          const session = userSessions[userId];
          if (session && session.step === "select_total_capacity") {
            const capacity = parseInt(userText.replace("總人數 ", ""), 10);
            session.totalCapacity = isNaN(capacity) ? 4 : capacity;
            session.step = "select_current_count";

            const msg = generateCurrentCountMessage(session.totalCapacity);
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [msg],
            });
          }
        }
        // 接收目前已有幾位
        else if (userText.startsWith("目前人數 ")) {
          const session = userSessions[userId];
          if (session && session.step === "select_current_count") {
            const rawCount = userText.replace("目前人數 ", "").trim();
            session.currentCount = rawCount === "" ? 0 : parseInt(rawCount, 10);

            const emojiMap = {
              羽球: "🏸",
              籃球: "🏀",
              排球: "🏐",
              足球: "⚽",
              網球: "🎾",
            };
            const emoji = emojiMap[session.sport] || "🏸";

            const flexCard = generateCreateEventFlex({
              emoji,
              sport: session.sport,
              dateStr: session.dateStr,
              timeStr: session.timeStr,
              locationName: session.locationName,
              regionLabel: session.regionLabel,
              totalCapacity: session.totalCapacity,
              currentCount: session.currentCount,
            });

            delete userSessions[userId];

            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [flexCard],
            });
          }
        }
      } else if (event.type === "postback") {
        const data = event.postback.data;

        if (data.startsWith("action=select_date")) {
          const params = new URLSearchParams(data);
          const sport = params.get("sport");
          const selectedDate = event.postback.params.date;
          const formattedDate = selectedDate.replace(/-/g, "/");

          userSessions[userId] = {
            step: "select_time",
            sport,
            dateStr: formattedDate,
          };

          const timeMsg = generateTimePickerMessage(sport, formattedDate);
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [timeMsg],
          });
        } else if (data.startsWith("action=select_time")) {
          const params = new URLSearchParams(data);
          const sport = params.get("sport");
          const dateStr = params.get("date");
          const selectedTime = event.postback.params.time;

          const session = userSessions[userId] || {};
          session.sport = sport;
          session.dateStr = dateStr;
          session.timeStr = selectedTime;
          session.step = "get_location";
          userSessions[userId] = session;

          const locMsg = generateLocationRequestMessage(
            sport,
            dateStr,
            selectedTime,
          );
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [locMsg],
          });
        }
      } else if (
        event.type === "message" &&
        event.message.type === "location"
      ) {
        const session = userSessions[userId];
        if (!session) {
          return res.status(200).send("OK");
        }

        const lat = event.message.latitude;
        const lng = event.message.longitude;
        const sport = session.sport;
        const apiKey = process.env.GOOGLE_MAPS_API_KEY;

        // 共用：呼叫新版 Places API (New)（必須用 POST + Header 傳遞 Key）
        const searchPlacesNew = async (queryText, radiusMeters) => {
          const response = await axios.post(
            "https://places.googleapis.com/v1/places:searchText",
            {
              textQuery: queryText,
              locationBias: {
                circle: {
                  center: { latitude: lat, longitude: lng },
                  radius: radiusMeters,
                },
              },
              maxResultCount: 10,
              languageCode: "zh-TW",
            },
            {
              headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": apiKey,
                "X-Goog-FieldMask":
                  "places.id,places.displayName,places.formattedAddress",
              },
            },
          );
          return response.data.places || [];
        };

        // 1. 處理「我要揪團」的場地搜尋（改用 Flex 輪播卡片顯示名稱、地址、看地圖與選場地）
        if (session.step === "get_location") {
          try {
            let results = await searchPlacesNew(`${sport}場`, 5000.0);

            if (results.length === 0) {
              results = await searchPlacesNew("運動中心", 8000.0);
            }

            let venues = results.map((item) => ({
              name: item.displayName?.text || "未命名場地",
              address: item.formattedAddress || "地址未提供",
            }));

            if (venues.length === 0) {
              venues = [{ name: "附近運動中心", address: "請自行確認地址" }];
            }

            const flexMsg = generateNearbyLocationsFlex(venues, sport);
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [flexMsg],
            });
          } catch (error) {
            console.error(
              "Google Maps API 查詢失敗：",
              error.response?.data || error.message,
            );
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [
                {
                  type: "text",
                  text: "抱歉，尋找附近場地時發生錯誤，請直接手動輸入場地名稱：",
                },
              ],
            });
          }
        }
        // 2. 處理「純找場地」的搜尋
        else if (session.step === "search_get_location") {
          try {
            const results = await searchPlacesNew(`${sport}場`, 3000.0);

            if (results.length === 0) {
              await client.replyMessage({
                replyToken: event.replyToken,
                messages: [
                  {
                    type: "text",
                    text: `附近 3 公里內暫時找不到相關的${sport}場地 😅`,
                  },
                ],
              });
            } else {
              const venues = results.map((item) => ({
                name: item.displayName?.text || "未命名場地",
                address: item.formattedAddress || "地址請見地圖",
                place_id: item.id,
              }));

              const flexMsg = generateNearbyVenuesFlex(venues, sport);
              await client.replyMessage({
                replyToken: event.replyToken,
                messages: [flexMsg],
              });
            }
            delete userSessions[userId];
          } catch (error) {
            console.error(
              "Google Places API 查詢失敗：",
              error.response?.data || error.message,
            );
            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [
                {
                  type: "text",
                  text: "抱歉，搜尋附近場地時發生錯誤，請稍後再試。",
                },
              ],
            });
          }
        }
      }
    }
  }

  res.status(200).send("OK");
});

app.listen(PORT, function () {
  console.log(`Server is running on port ${PORT}`);
});
