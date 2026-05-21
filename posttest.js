fetch("http://172.16.48.183:8000/post", {
  method: "POST",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    "messages":[
        {
            "type": "trafficLightState",
            "message": {
                "id": "4.1",
                "state": "green"
            }
        }
    ]
  })
});

// fetch("http://0.0.0.0:5501/post", {
//   method: "POST",
//   headers: {
//     "Content-Type": "application/json"
//   },
//   body: JSON.stringify({
//     "messages": [
//       {
//         "type": "crossingGate",
//         "message": {
//           "id": "rail-1",
//           "state": "closing"
//         }
//       },
//       {
//         "type": "trainApproach",
//         "message": {
//           "id": "train-1",
//           "expectedArrival": new Date(Date.now() + 1000).toISOString()
//         }
//       }
//     ],
//     "timestamp": new Date().toISOString()
//   })
// });

// setTimeout(() => {
//   fetch("http://0.0.0.0:5501/post", {
//     method: "POST",
//     headers: {
//       "Content-Type": "application/json"
//     },
//     body: JSON.stringify({
//       "messages": [
//         {
//           "type": "crossingGate",
//           "message": {
//             "id": "rail-1",
//             "state": "open"
//           }
//         }
//       ],
//       "timestamp": new Date().toISOString()
//     })
//   });
// }, 5000);

// fetch("http://0.0.0.0:5501/post", {
//   method: "POST",
//   headers: {
//     "Content-Type": "application/json"
//   },
//   body: JSON.stringify({
//     "messages": [
//       {
//         "type": "crossingGate",
//         "message": {
//           "id": "rail-1",
//           "state": "open"
//         }
//       }
//     ],
//     "timestamp": new Date().toISOString()
//   })
// });

// fetch("http://172.16.48.183:8000/post", {
//   method: "POST",
//   headers: {
//     "Content-Type": "application/json"
//   },
//   body: JSON.stringify({
//     "messages": [
//       {
//         "type": "trainApproach",
//         "message": {
//           "id": "train-1",
//           "expectedArrival": new Date(Date.now() + 1000).toISOString()
//         }
//       }
//     ],
//     "timestamp": new Date().toISOString()
//   })
// });