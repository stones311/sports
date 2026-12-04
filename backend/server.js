require("dotenv").config();
const express = require("express");
const axios = require("axios");
const path = require("path");
const { messagingApi } = require("@line/bot-sdk");
const {
  getSportEmoji,
  generateSportChoiceMessage,
  generateDatePickerMessage,
  generateTimePickerMessage,
  generateLocationRequestMessage,
  generateNearbyLocationsFlex,
  generateHostChoiceMessage,
  generateTotalCapacityMessage,
  generateCurrentCountMessage,
  generateConfirmEventFlex,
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
app.use(express.static(path.join(__dirname, "public")));

const userSessions = {};
const publishedEvents = [];

const MIN_ADVANCE_MINUTES = 15;

function parseTaiwanDateTimeToMs(dateStr, timeStr) {
  if (!dateStr || !timeStr) return null;
  const isoDate = dateStr.trim().replace(/\//g, "-");
  const normalizedTime =
    timeStr.trim().length === 5 ? `${timeStr.trim()}:00` : timeStr.trim();
  const ms = Date.parse(`${isoDate}T${normalizedTime}+08:00`);
  return Number.isNaN(ms) ? null : ms;
}

function isWithinBufferOrPast(
  dateStr,
  timeStr,
  bufferMinutes = MIN_ADVANCE_MINUTES,
) {
  const selectedMs = parseTaiwanDateTimeToMs(dateStr, timeStr);
  if (selectedMs === null) return false;
  const earliestAllowedMs = Date.now() + bufferMinutes * 60 * 1000;
  return selectedMs < earliestAllowedMs;
}

function calcDistanceKm(lat1, lng1, lat2, lng2) {
  if (
    typeof lat2 !== "number" ||
    typeof lng2 !== "number" ||
    Number.isNaN(lat2) ||
    Number.isNaN(lng2)
  ) {
    return Number.POSITIVE_INFINITY;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function handleBackStep(userId, replyToken) {
  const session = userSessions[userId];
  if (!session) {
    await client.replyMessage({
      replyToken,
      messages: [
        {
          type: "text",
          text: "目前沒有進行中的填寫流程，請輸入「我要揪團」重新開始。",
        },
      ],
    });
    return;
  }

  switch (session.step) {
    case "select_date":
      session.step = "select_sport";
      await client.replyMessage({
        replyToken,
        messages: [generateSportChoiceMessage()],
      });
      break;

    case "select_time":
      session.step = "select_date";
      await client.replyMessage({
        replyToken,
        messages: [generateDatePickerMessage(session.sport)],
      });
      break;

    case "get_location":
    case "select_location":
      session.step = "select_time";
      await client.replyMessage({
        replyToken,
        messages: [generateTimePickerMessage(session.sport, session.dateStr)],
      });
      break;

    case "select_host_region":
      session.step = "get_location";
      await client.replyMessage({
        replyToken,
        messages: [
          generateLocationRequestMessage(
            session.sport,
            session.dateStr,
            session.timeStr,
          ),
        ],
      });
      break;

    case "select_total_capacity":
      session.step = "select_host_region";
      await client.replyMessage({
        replyToken,
        messages: [generateHostChoiceMessage(session.locationName)],
      });
      break;

    case "select_current_count":
      session.step = "select_total_capacity";
      await client.replyMessage({
        replyToken,
        messages: [generateTotalCapacityMessage()],
      });
      break;

    case "confirm_event":
      session.step = "select_current_count";
      await client.replyMessage({
        replyToken,
        messages: [generateCurrentCountMessage(session.totalCapacity)],
      });
      break;

    default:
      session.step = "select_sport";
      await client.replyMessage({
        replyToken,
        messages: [generateSportChoiceMessage()],
      });
      break;
  }
}

app.get("/", function (req, res) {
  res.send("SportSync Backend is running!");
});

app.get("/webhook", function (req, res) {
  res.status(200).send("Webhook Verified Successfully!");
});

app.get("/api/events", function (req, res) {
  res.json({ events: publishedEvents });
});

app.get("/api/venues", async function (req, res) {
  const { lat, lng, sport } = req.query;
  if (!lat || !lng || !sport) {
    return res.status(400).json({ error: "缺少必要參數" });
  }

  const userLat = parseFloat(lat);
  const userLng = parseFloat(lng);

  const queryMap = {
    籃球: "籃球場",
    羽球: "羽球館 羽球場",
    排球: "排球場",
    足球: "足球場",
  };
  const searchQuery = queryMap[sport] || `${sport}場`;

  const latDelta = 0.027;
  const lngDelta = 0.03;

  try {
    const response = await axios.post(
      "https://places.googleapis.com/v1/places:searchText",
      {
        textQuery: searchQuery,
        locationRestriction: {
          rectangle: {
            low: {
              latitude: userLat - latDelta,
              longitude: userLng - lngDelta,
            },
            high: {
              latitude: userLat + latDelta,
              longitude: userLng + lngDelta,
            },
          },
        },
        maxResultCount: 15,
        languageCode: "zh-TW",
      },
      {
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": process.env.GOOGLE_MAPS_API_KEY,
          "X-Goog-FieldMask":
            "places.id,places.displayName,places.formattedAddress,places.location,places.types",
        },
      },
    );

    const rawPlaces = response.data.places || [];

    const excludeKeywords = [
      "用品",
      "專賣店",
      "餐廳",
      "咖啡",
      "停車場",
      "飯店",
      "診所",
    ];
    const filteredPlaces = rawPlaces.filter((place) => {
      const name = place.displayName?.text || "";
      if (excludeKeywords.some((kw) => name.includes(kw))) return false;

      const types = place.types || [];
      const isSportsVenue =
        name.includes(sport) ||
        name.includes("運動中心") ||
        name.includes("體育館") ||
        name.includes("運動公園") ||
        types.includes("sports_complex") ||
        types.includes("athletic_field") ||
        types.includes("stadium");

      return isSportsVenue;
    });

    res.json(filteredPlaces);
  } catch (error) {
    console.error(
      "互動地圖查詢場地失敗：",
      error.response?.data || error.message,
    );
    res.status(500).json({ error: "查詢失敗" });
  }
});

app.post("/webhook", async function (req, res) {
  const events = req.body.events;

  if (events && events.length > 0) {
    for (const event of events) {
      const userId = event.source?.userId;
      if (!userId) continue;

      if (event.type === "message" && event.message.type === "text") {
        const userText = event.message.text.trim();

        if (userText === "返回上一題") {
          await handleBackStep(userId, event.replyToken);
          continue;
        }

        if (userText === "我要揪團") {
          userSessions[userId] = { step: "select_sport" };
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateSportChoiceMessage()],
          });
        } else if (userText === "找場地" || userText === "附近場地") {
          userSessions[userId] = { step: "search_select_sport" };
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateSearchSportMessage()],
          });
        } else if (userText.startsWith("找場地 運動:")) {
          const sport = userText.split("運動:")[1];
          userSessions[userId] = { step: "search_get_location", sport };
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateSearchLocationRequestMessage(sport)],
          });
        } else if (userText.startsWith("我要揪團 運動:")) {
          const sport = userText.split("運動:")[1];
          userSessions[userId] = { step: "select_date", sport };
          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateDatePickerMessage(sport)],
          });
        } else if (userText.startsWith("選擇場地 ")) {
          const locationName = userText.replace("選擇場地 ", "").trim();
          const session = userSessions[userId] || {
            sport: "羽球",
            dateStr: "未填寫",
            timeStr: "未填寫",
          };
          session.locationName = locationName || "未命名場地";
          session.step = "select_host_region";
          userSessions[userId] = session;

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateHostChoiceMessage(session.locationName)],
          });
        } else if (userText.startsWith("設定地區")) {
          const session = userSessions[userId] || {
            sport: "羽球",
            dateStr: "未填寫",
            timeStr: "未填寫",
            locationName: "綜合運動中心",
          };
          session.regionLabel = userText.replace(/^設定地區\s*/, "").trim();
          session.step = "select_total_capacity";
          userSessions[userId] = session;

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateTotalCapacityMessage()],
          });
        } else if (userText.startsWith("總人數 ")) {
          const session = userSessions[userId] || {
            sport: "羽球",
            dateStr: "未填寫",
            timeStr: "未填寫",
            locationName: "綜合運動中心",
            regionLabel: "北 (北北基)",
          };
          const capacity = parseInt(userText.replace("總人數 ", ""), 10);

          if (Number.isNaN(capacity) || capacity < 2 || capacity > 12) {
            session.step = "select_total_capacity";
            userSessions[userId] = session;

            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [
                generateTotalCapacityMessage(
                  "總人數至少需要 2 人才能揪團，請重新選擇（2 ~ 12 人）！",
                ),
              ],
            });
            continue;
          }

          session.totalCapacity = capacity;
          session.step = "select_current_count";
          userSessions[userId] = session;

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateCurrentCountMessage(session.totalCapacity)],
          });
        } else if (
          userText.startsWith("缺幾人 ") ||
          userText.startsWith("目前人數 ")
        ) {
          const session = userSessions[userId] || {
            sport: "羽球",
            dateStr: "未填寫",
            timeStr: "未填寫",
            locationName: "綜合運動中心",
            regionLabel: "北 (北北基)",
            totalCapacity: 4,
          };
          const totalCap = Math.max(
            parseInt(session.totalCapacity, 10) || 4,
            2,
          );
          const maxAllowedMissing = Math.max(totalCap - 1, 1);
          const rawNum = parseInt(
            userText.replace(/^(缺幾人|目前人數)\s*/, "").trim(),
            10,
          );

          if (Number.isNaN(rawNum) || rawNum < 1) {
            session.step = "select_current_count";
            userSessions[userId] = session;

            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [
                generateCurrentCountMessage(
                  totalCap,
                  "揪團至少需要缺 1 位球友（不能填 0 人或不缺人），請重新選擇！",
                ),
              ],
            });
            continue;
          }

          const safeMissing = Math.min(rawNum, maxAllowedMissing);
          session.missingCount = safeMissing;
          session.currentCount = Math.max(totalCap - safeMissing, 1);
          session.step = "confirm_event";
          userSessions[userId] = session;

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateConfirmEventFlex(session)],
          });
        } else if (userText === "確認發布揪團") {
          const session = userSessions[userId] || {
            sport: "羽球",
            dateStr: "未填寫",
            timeStr: "未填寫",
            locationName: "綜合運動中心",
            regionLabel: "北 (北北基)",
            totalCapacity: 4,
            currentCount: 0,
            missingCount: 4,
          };
          const totalCap = session.totalCapacity || 4;
          const currentCnt = Number.isInteger(session.currentCount)
            ? session.currentCount
            : 0;
          const missingCnt = Number.isInteger(session.missingCount)
            ? session.missingCount
            : Math.max(totalCap - currentCnt, 0);
          const emoji = getSportEmoji(session.sport);

          const eventRecord = {
            id: `evt_${Date.now()}`,
            hostUserId: userId,
            emoji,
            sport: session.sport,
            dateStr: session.dateStr,
            timeStr: session.timeStr,
            locationName: session.locationName,
            regionLabel: session.regionLabel,
            totalCapacity: totalCap,
            currentCount: currentCnt,
            missingCount: missingCnt,
            publishedToExplore: true,
            createdAt: new Date().toISOString(),
          };

          publishedEvents.unshift(eventRecord);

          const flexCard = generateCreateEventFlex({
            emoji,
            sport: session.sport,
            dateStr: session.dateStr,
            timeStr: session.timeStr,
            locationName: session.locationName,
            regionLabel: session.regionLabel,
            totalCapacity: totalCap,
            currentCount: currentCnt,
            missingCount: missingCnt,
          });

          delete userSessions[userId];

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [flexCard],
          });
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

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [generateTimePickerMessage(sport, formattedDate)],
          });
        } else if (data.startsWith("action=select_time")) {
          const params = new URLSearchParams(data);
          const sport = params.get("sport");
          const dateStr = params.get("date");
          const selectedTime = event.postback.params.time;

          if (
            isWithinBufferOrPast(dateStr, selectedTime, MIN_ADVANCE_MINUTES)
          ) {
            const session = userSessions[userId] || {};
            session.sport = sport;
            session.dateStr = dateStr;
            session.step = "select_time";
            userSessions[userId] = session;

            await client.replyMessage({
              replyToken: event.replyToken,
              messages: [
                generateTimePickerMessage(
                  sport,
                  dateStr,
                  `不能選擇過去或 ${MIN_ADVANCE_MINUTES} 分鐘內的時間，請至少選擇 ${MIN_ADVANCE_MINUTES} 分鐘後的時間！`,
                ),
              ],
            });
            continue;
          }

          const session = userSessions[userId] || {};
          session.sport = sport;
          session.dateStr = dateStr;
          session.timeStr = selectedTime;
          session.step = "get_location";
          userSessions[userId] = session;

          await client.replyMessage({
            replyToken: event.replyToken,
            messages: [
              generateLocationRequestMessage(sport, dateStr, selectedTime),
            ],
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
                  "places.id,places.displayName,places.formattedAddress,places.location",
              },
            },
          );
          return response.data.places || [];
        };

        if (session.step === "get_location") {
          try {
            let results = await searchPlacesNew(`${sport}場`, 5000.0);

            if (results.length === 0) {
              results = await searchPlacesNew("運動中心", 8000.0);
            }

            let venues = results.map((item) => {
              const pLat = item.location?.latitude;
              const pLng = item.location?.longitude;
              const distanceKm = calcDistanceKm(lat, lng, pLat, pLng);
              return {
                name: item.displayName?.text || "未命名場地",
                address: item.formattedAddress || "地址未提供",
                distanceKm,
              };
            });

            venues.sort((a, b) => a.distanceKm - b.distanceKm);

            if (venues.length === 0) {
              venues = [
                {
                  name: "附近運動中心",
                  address: "請自行確認地址",
                  distanceKm: null,
                },
              ];
            }

            session.step = "select_location";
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
                  text: "抱歉，尋找附近場地時發生錯誤，請點下方按鈕返回上一題或直接手動輸入場地名稱：",
                  quickReply: {
                    items: [
                      {
                        type: "action",
                        action: {
                          type: "message",
                          label: "⬅️ 返回上一題",
                          text: "返回上一題",
                        },
                      },
                    ],
                  },
                },
              ],
            });
          }
        } else if (session.step === "search_get_location") {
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
              const venues = results
                .map((item) => {
                  const pLat = item.location?.latitude;
                  const pLng = item.location?.longitude;
                  const distanceKm = calcDistanceKm(lat, lng, pLat, pLng);
                  return {
                    name: item.displayName?.text || "未命名場地",
                    address: item.formattedAddress || "地址請見地圖",
                    place_id: item.id,
                    distanceKm,
                  };
                })
                .sort((a, b) => a.distanceKm - b.distanceKm);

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
