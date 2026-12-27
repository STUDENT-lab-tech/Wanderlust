
const mongoose = require("mongoose");
const Schema = mongoose.Schema;

const reviewSchema = new Schema({

    listing: {
        type: Schema.Types.ObjectId,
        ref: "Listing",
        required: true
    },

    author: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    rating: {
        type: Number,
        required: true,
        min: 1,
        max: 5
    },

    comment: {
        type: String,
        required: true,
        trim: true,
        minlength: 5,
        maxlength: 1000
    }

}, { timestamps: true });

// One review per guest per property
reviewSchema.index(
    { listing: 1, author: 1 },
    { unique: true }
);

module.exports = mongoose.model("Review", reviewSchema);
