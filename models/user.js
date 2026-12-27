
const mongoose = require("mongoose");
const passportLocalMongoose = require("passport-local-mongoose");

const userSchema = new mongoose.Schema({

    email: {
        type: String,
        required: true,
        unique: true
    },

    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },

    isHost: {
        type: Boolean,
        default: false
    },

    wishlist: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Listing"
        }
    ]

});

// Password hashing and authentication
userSchema.plugin(
    passportLocalMongoose.default || passportLocalMongoose
);

module.exports = mongoose.model("User", userSchema);
