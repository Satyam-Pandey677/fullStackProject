import mongoose from "mongoose"

export const dbConnect = async() => {
    console.log(process.env.DB_URL);
    
    const connect  =await mongoose.connect(`${process.env.DB_URL}`,{
        dbName:"bidding"
    });
    if(connect){
        console.log("DB Connection successfull")
    }
}