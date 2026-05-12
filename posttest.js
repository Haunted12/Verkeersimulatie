fetch("http://0.0.0.0:5501/post", {
  method: "POST",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    "messages":[
        {
            "type": "trafficLightState",
            "message": {
                "id": "8.1",
                "state": "red"
            }
        },
    ],
    "timestamp": new Date().toISOString()
})
});
  
// async function main() {
//     const response = await fetch("http://172.16.48.158:8000/post", {
//         method: "POST",
//         headers: {
//             "Content-Type": "application/json"
//         },
//         body: JSON.stringify({
//             messages: [
//                 {
//                     type: "vehicleWaiting",
//                     message: {
//                         id: "s-1"
//                     }
//                 }
//             ]
//         })
//     });

//     if (!response.ok) {
//         throw new Error(`Request failed with status ${response.status}`);
//     }
// }

// main().catch((error) => {
//     console.error(error);
//     process.exitCode = 1;
// });