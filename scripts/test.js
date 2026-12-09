import { sleep } from "k6"
import http from "k6/http"

export const options = {
    vus: 100,
    duration: "20s"
}

export default function () {
    // Pass token at runtime: k6 run -e TOKEN=<your_jwt> scripts/test.js
    const token = __ENV.TOKEN || ""

    const res = http.get(
        "http://localhost:5002/api/product/all-products",{
            headers:{
                Authorization:`Bearer ${token}`
            }
        }
    )
    sleep(1)
}